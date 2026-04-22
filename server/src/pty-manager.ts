// Dynamic import — node-pty is native and may not be available
let pty: typeof import("node-pty") | null = null;
let ptyAvailable = false;

try {
  pty = await import("node-pty");
  // Probe: try to actually spawn a PTY to verify it works at runtime
  const shell = process.platform === "win32" ? "powershell.exe" : (process.env.SHELL || "/bin/zsh");
  const probe = pty.spawn(shell, [], {
    name: "xterm-256color", cols: 10, rows: 2, cwd: process.env.HOME || "/tmp",
  });
  probe.kill();
  ptyAvailable = true;
  console.log("[pty] node-pty loaded and verified successfully");
} catch (err) {
  pty = null;
  ptyAvailable = false;
  console.warn("[pty] node-pty not available — interactive terminal disabled, using fallback.", String(err));
}

export function isPtyAvailable(): boolean {
  return ptyAvailable;
}

const MAX_TERMINALS = 10;
const SCROLLBACK_SIZE = 10_000; // bytes

export interface TerminalInfo {
  id: string;
  name: string;
  createdBy: string;
  pty: any; // IPty when available
  scrollback: string;
  getScrollback: () => string;
}

export interface TerminalMeta {
  id: string;
  name: string;
  createdBy: string;
}

const terminals = new Map<string, TerminalInfo>();
let counter = 0;

// Cleanup on server shutdown
process.on("SIGTERM", () => destroyAllTerminals());
process.on("SIGINT", () => destroyAllTerminals());

// Detect user's shell
function getShell(): string {
  if (process.platform === "win32") return "powershell.exe";
  return process.env.SHELL || "/bin/zsh";
}

export function createTerminal(opts: {
  name: string;
  createdBy: string;
  cwd: string;
  cols?: number;
  rows?: number;
  onData?: (data: string) => void;
  onExit?: (code: number) => void;
}): TerminalInfo {
  if (!pty) {
    throw new Error("Interactive terminal not available (node-pty missing)");
  }
  if (terminals.size >= MAX_TERMINALS) {
    throw new Error("Max terminals reached (10)");
  }

  const id = `term-${++counter}-${Date.now().toString(36)}`;
  const shell = getShell();

  // Clean env: remove npm_config_prefix (conflicts with nvm)
  const cleanEnv = { ...process.env } as Record<string, string>;
  delete cleanEnv.npm_config_prefix;

  const ptyProcess = pty.spawn(shell, [], {
    name: "xterm-256color",
    cols: opts.cols || 120,
    rows: opts.rows || 40,
    cwd: opts.cwd,
    env: cleanEnv,
  });

  let scrollback = "";

  // Batched output for performance (especially over tunnel)
  let outputBuffer = "";
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  ptyProcess.onData((data: string) => {
    // Scrollback
    scrollback += data;
    if (scrollback.length > SCROLLBACK_SIZE) {
      scrollback = scrollback.slice(-SCROLLBACK_SIZE);
    }

    // Batch output in ~50ms windows
    outputBuffer += data;
    if (!flushTimer) {
      flushTimer = setTimeout(() => {
        opts.onData?.(outputBuffer);
        outputBuffer = "";
        flushTimer = null;
      }, 50);
    }
  });

  ptyProcess.onExit(({ exitCode }: { exitCode: number }) => {
    terminals.delete(id);
    opts.onExit?.(exitCode);
  });

  const info: TerminalInfo = {
    id,
    name: opts.name,
    createdBy: opts.createdBy,
    pty: ptyProcess,
    scrollback: "",
    getScrollback: () => scrollback,
  };

  terminals.set(id, info);
  return info;
}

export function getTerminal(id: string): TerminalInfo | undefined {
  return terminals.get(id);
}

export function listTerminals(): TerminalMeta[] {
  return Array.from(terminals.values()).map(({ id, name, createdBy }) => ({
    id, name, createdBy,
  }));
}

export function writeTerminal(id: string, data: string): boolean {
  const term = terminals.get(id);
  if (!term) return false;
  term.pty.write(data);
  return true;
}

export function resizeTerminal(id: string, cols: number, rows: number): boolean {
  const term = terminals.get(id);
  if (!term) return false;
  term.pty.resize(cols, rows);
  return true;
}

export function destroyTerminal(id: string): boolean {
  const term = terminals.get(id);
  if (!term) return false;
  term.pty.kill();
  terminals.delete(id);
  return true;
}

export function destroyAllTerminals(): void {
  for (const [id, term] of terminals) {
    term.pty.kill();
    terminals.delete(id);
  }
}
