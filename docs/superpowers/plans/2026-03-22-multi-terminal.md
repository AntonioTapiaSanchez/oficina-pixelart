# Multi-Terminal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-session textarea terminal with a real multi-tab terminal using xterm.js + node-pty, accessible locally, via remote tunnel, and in the Tauri desktop app.

**Architecture:** Server manages PTY processes via `pty-manager.ts` with WebSocket I/O. Client renders xterm.js instances in a tabbed container. Legacy `/api/terminal/exec` kept for non-interactive agent commands. Graceful fallback if node-pty unavailable.

**Tech Stack:** `node-pty` (server PTY), `@xterm/xterm` + `@xterm/addon-fit` + `@xterm/addon-web-links` (client terminal), existing Express + WS infrastructure.

**Critical constraints:**
- All existing functionality must keep working (agents, chat, workflows, remote, Tauri app)
- Must work via Cloudflare tunnel (remote access)
- Must work in Tauri desktop app (bundled via GitHub Actions)
- `node-pty` is native — needs prebuilt binaries or graceful fallback

---

## File Structure

### New Files
| File | Responsibility |
|------|---------------|
| `server/src/pty-manager.ts` | PTY lifecycle: create, write, resize, destroy, scrollback buffer |
| `server/src/pty-routes.ts` | REST endpoints for terminal CRUD + WebSocket event routing |
| `client/src/components/XTerminal.tsx` | Single xterm.js terminal instance (one per tab) |
| `client/src/components/TerminalTabs.tsx` | Multi-tab container replacing TerminalPanel.tsx |
| `server/tests/pty-manager.test.ts` | Tests for PTY manager |

### Modified Files
| File | Changes |
|------|---------|
| `shared/src/types.ts` | New WSEvent variants for terminal:input/output/resize/created/closed |
| `client/src/store.ts` | Replace terminal state with multi-tab model |
| `client/src/ws-client.ts` | Handle new terminal WS events |
| `client/src/components/Sidebar.tsx` | No change needed (terminal section already exists) |
| `client/src/components/MainPanel.tsx` | Render TerminalTabs instead of TerminalPanel |
| `server/src/routes.ts` | Register pty-routes |
| `server/src/ws.ts` | Route terminal:input and terminal:resize from clients |
| `server/package.json` | Add node-pty dependency |
| `client/package.json` | Add xterm dependencies |
| `scripts/bundle-server.mjs` | Exclude node-pty from esbuild (native module) |
| `src-tauri/tauri.conf.json` | Add node-pty native binaries to resources |
| `.github/workflows/build-tauri.yml` | Ensure node-pty prebuilds are available |

### Removed Files
| File | Replacement |
|------|------------|
| `client/src/components/TerminalPanel.tsx` | `TerminalTabs.tsx` + `XTerminal.tsx` |

**Note:** `server/src/terminal-routes.ts` is KEPT — it provides `/api/terminal/exec` for non-interactive agent commands.

---

### Task 1: Install dependencies

**Files:**
- Modify: `server/package.json`
- Modify: `client/package.json`

- [ ] **Step 1: Add server dependencies**

```bash
npm install -w server node-pty
```

- [ ] **Step 2: Add client dependencies**

```bash
npm install -w client @xterm/xterm @xterm/addon-fit @xterm/addon-web-links
```

- [ ] **Step 3: Verify installation**

```bash
node -e "require('node-pty'); console.log('node-pty OK')"
```

Expected: `node-pty OK` (confirms native module compiled)

- [ ] **Step 4: Commit**

```bash
git add server/package.json client/package.json package-lock.json
git commit -m "chore: add node-pty and xterm dependencies"
```

---

### Task 2: Shared types — new WSEvent variants

**Files:**
- Modify: `shared/src/types.ts:52-81` (WSEvent union)

- [ ] **Step 1: Add new terminal WSEvent types**

In `shared/src/types.ts`, add these variants to the WSEvent union (after the existing `terminal:exit` line ~76):

```typescript
// New multi-terminal events (add after existing terminal:exit)
| { type: "terminal:data"; terminalId: string; data: string }
| { type: "terminal:created"; terminalId: string; name: string; createdBy: string }
| { type: "terminal:closed"; terminalId: string }
| { type: "terminal:input"; terminalId: string; data: string }
| { type: "terminal:resize"; terminalId: string; cols: number; rows: number }
```

Keep the old `terminal:output` and `terminal:exit` types — they're still used by `/api/terminal/exec`.

- [ ] **Step 2: Build shared**

```bash
npm run build -w shared
```

Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add shared/src/types.ts
git commit -m "feat: add multi-terminal WSEvent types"
```

---

### Task 3: PTY Manager (server)

**Files:**
- Create: `server/src/pty-manager.ts`
- Create: `server/tests/pty-manager.test.ts`

- [ ] **Step 1: Write the test**

Create `server/tests/pty-manager.test.ts`:

```typescript
import { describe, it, expect, afterEach } from "vitest";
import { createTerminal, getTerminal, listTerminals, destroyTerminal, destroyAllTerminals } from "../src/pty-manager.js";

afterEach(() => {
  destroyAllTerminals();
});

describe("pty-manager", () => {
  it("creates a terminal with unique ID", () => {
    const term = createTerminal({ name: "Test 1", createdBy: "user", cwd: "/tmp" });
    expect(term.id).toBeTruthy();
    expect(term.name).toBe("Test 1");
    expect(term.createdBy).toBe("user");
  });

  it("lists active terminals", () => {
    createTerminal({ name: "T1", createdBy: "user", cwd: "/tmp" });
    createTerminal({ name: "T2", createdBy: "agent-abc", cwd: "/tmp" });
    const list = listTerminals();
    expect(list).toHaveLength(2);
    expect(list.map(t => t.name)).toEqual(["T1", "T2"]);
  });

  it("destroys a terminal", () => {
    const term = createTerminal({ name: "T1", createdBy: "user", cwd: "/tmp" });
    const destroyed = destroyTerminal(term.id);
    expect(destroyed).toBe(true);
    expect(getTerminal(term.id)).toBeUndefined();
    expect(listTerminals()).toHaveLength(0);
  });

  it("returns false when destroying non-existent terminal", () => {
    expect(destroyTerminal("nonexistent")).toBe(false);
  });

  it("enforces max 10 terminals", () => {
    for (let i = 0; i < 10; i++) {
      createTerminal({ name: `T${i}`, createdBy: "user", cwd: "/tmp" });
    }
    expect(() => createTerminal({ name: "T11", createdBy: "user", cwd: "/tmp" }))
      .toThrow("Max terminals reached");
  });

  it("stores scrollback buffer", (done) => {
    const term = createTerminal({ name: "T1", createdBy: "user", cwd: "/tmp" });
    // PTY emits data on spawn (shell prompt)
    setTimeout(() => {
      const scroll = term.getScrollback();
      expect(scroll.length).toBeGreaterThan(0);
      done();
    }, 500);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -w server -- --run pty-manager
```

Expected: FAIL — module not found

- [ ] **Step 3: Implement pty-manager.ts**

Create `server/src/pty-manager.ts`:

```typescript
// Dynamic import — node-pty is native and may not be available
let pty: typeof import("node-pty") | null = null;
let ptyAvailable = false;

try {
  pty = await import("node-pty");
  ptyAvailable = true;
  console.log("[pty] node-pty loaded successfully");
} catch {
  console.warn("[pty] node-pty not available — interactive terminal disabled, using fallback");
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

// Detect user's shell
function getShell(): string {
  if (process.platform === "win32") return "powershell.exe";
  return process.env.SHELL || "/bin/zsh";
}

// Cleanup on server shutdown
process.on("SIGTERM", () => destroyAllTerminals());
process.on("SIGINT", () => destroyAllTerminals());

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

  const ptyProcess = pty.spawn(shell, [], {
    name: "xterm-256color",
    cols: opts.cols || 120,
    rows: opts.rows || 40,
    cwd: opts.cwd,
    env: process.env as Record<string, string>,
  });

  let scrollback = "";

  ptyProcess.onData((data) => {
    // Append to scrollback buffer (circular)
    scrollback += data;
    if (scrollback.length > SCROLLBACK_SIZE) {
      scrollback = scrollback.slice(-SCROLLBACK_SIZE);
    }
    opts.onData?.(data);
  });

  ptyProcess.onExit(({ exitCode }) => {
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
```

- [ ] **Step 4: Run tests**

```bash
npm test -w server -- --run pty-manager
```

Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/pty-manager.ts server/tests/pty-manager.test.ts
git commit -m "feat: add PTY manager for multi-terminal support"
```

---

### Task 4: PTY REST routes (server)

**Files:**
- Create: `server/src/pty-routes.ts`
- Modify: `server/src/routes.ts:694` (register routes)

- [ ] **Step 1: Create pty-routes.ts**

```typescript
import { Router } from "express";
import {
  createTerminal, listTerminals, destroyTerminal, resizeTerminal, getTerminal, isPtyAvailable,
} from "./pty-manager.js";
import { getState } from "./state.js";
import { broadcast } from "./ws.js";

export function createPtyRoutes(): Router {
  const router = Router();

  // Check terminal capabilities
  router.get("/api/terminal/capabilities", (_req, res) => {
    res.json({ interactive: isPtyAvailable() });
  });

  // List active terminals
  router.get("/api/terminal/list", (_req, res) => {
    res.json({ terminals: listTerminals() });
  });

  // Create new terminal
  router.post("/api/terminal/create", (req, res) => {
    const projectPath = getState()?.path;
    if (!projectPath) {
      res.status(400).json({ error: "No project connected" });
      return;
    }
    const { name, createdBy, cols, rows } = req.body;
    try {
      const term = createTerminal({
        name: name || `Terminal ${listTerminals().length + 1}`,
        createdBy: createdBy || "user",
        cwd: projectPath,
        cols,
        rows,
        onData: (data) => {
          broadcast({ type: "terminal:data", terminalId: term.id, data });
        },
        onExit: (code) => {
          broadcast({ type: "terminal:exit", terminalId: term.id, code });
          broadcast({ type: "terminal:closed", terminalId: term.id });
        },
      });

      broadcast({
        type: "terminal:created",
        terminalId: term.id,
        name: term.name,
        createdBy: term.createdBy,
      });

      res.json({ terminalId: term.id, name: term.name });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Destroy terminal
  router.delete("/api/terminal/:id", (req, res) => {
    const destroyed = destroyTerminal(req.params.id);
    if (destroyed) {
      broadcast({ type: "terminal:closed", terminalId: req.params.id });
    }
    res.json({ ok: destroyed });
  });

  // Resize terminal
  router.post("/api/terminal/:id/resize", (req, res) => {
    const { cols, rows } = req.body;
    const ok = resizeTerminal(req.params.id, cols, rows);
    res.json({ ok });
  });

  // Get scrollback (for reconnecting clients)
  router.get("/api/terminal/:id/scrollback", (req, res) => {
    const term = getTerminal(req.params.id);
    if (!term) {
      res.status(404).json({ error: "Terminal not found" });
      return;
    }
    res.json({ data: term.getScrollback() });
  });

  return router;
}
```

- [ ] **Step 2: Register routes in routes.ts**

In `server/src/routes.ts`, near line 694 where `terminal-routes` is registered:

Add import at top:
```typescript
import { createPtyRoutes } from "./pty-routes.js";
```

Add after the existing terminal routes registration:
```typescript
router.use(createPtyRoutes());
```

- [ ] **Step 3: Route terminal:input and terminal:resize via WebSocket**

In `server/src/ws.ts`, add a top-level import:

```typescript
import { writeTerminal, resizeTerminal } from "./pty-manager.js";
```

Then inside the `ws.on("message", ...)` handler (line 43-68), after the voice message checks and before `routeWSMessage()`, add:

```typescript
try {
  const msg = JSON.parse(text);
  if (msg.type === "terminal:input") {
    writeTerminal(msg.terminalId, msg.data);
    return; // Don't broadcast input
  }
  if (msg.type === "terminal:resize") {
    resizeTerminal(msg.terminalId, msg.cols, msg.rows);
    return;
  }
} catch { /* already parsed above for voice, fall through */ }
```

Note: The `try/catch` around JSON.parse already exists in the voice handling block above — integrate the terminal checks into that same block, after the voice checks.

- [ ] **Step 4: Build and verify**

```bash
npm run build -w shared && npm run build -w server
```

Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add server/src/pty-routes.ts server/src/routes.ts server/src/ws.ts
git commit -m "feat: add PTY REST routes and WebSocket routing"
```

---

### Task 5: Client store — multi-tab terminal state

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add TerminalTab interface and update state**

In `client/src/store.ts`, replace the `TerminalLine` interface and terminal state:

Add new interface (near line 59, replacing TerminalLine):
```typescript
export interface TerminalTab {
  id: string;
  name: string;
  createdBy: string;  // "user" | agent ID | "chat" | "workflow:<id>"
  alive: boolean;     // PTY still running
}

// Keep TerminalLine for legacy /exec support
export interface TerminalLine {
  text: string;
  type: 'stdout' | 'stderr' | 'command' | 'system';
}
```

Replace terminal state fields (lines 195-198) with:
```typescript
// Multi-terminal
terminals: Record<string, TerminalTab>;
activeTerminalId: string | null;

// Legacy single-terminal (kept for /exec fallback)
terminalHistory: string[];
terminalOutput: TerminalLine[];
terminalRunning: boolean;
```

Add new actions to the interface:
```typescript
// Multi-terminal actions
addTerminalTab: (tab: TerminalTab) => void;
removeTerminalTab: (id: string) => void;
setActiveTerminalId: (id: string | null) => void;
setTerminalAlive: (id: string, alive: boolean) => void;
```

Add initial state:
```typescript
terminals: {},
activeTerminalId: null,
```

Add action implementations:
```typescript
addTerminalTab: (tab) =>
  set((s) => ({
    terminals: { ...s.terminals, [tab.id]: tab },
    activeTerminalId: tab.id, // auto-switch to new tab
  })),

removeTerminalTab: (id) =>
  set((s) => {
    const { [id]: _, ...rest } = s.terminals;
    const ids = Object.keys(rest);
    return {
      terminals: rest,
      activeTerminalId: s.activeTerminalId === id
        ? (ids[ids.length - 1] || null)
        : s.activeTerminalId,
    };
  }),

setActiveTerminalId: (id) => set({ activeTerminalId: id }),

setTerminalAlive: (id, alive) =>
  set((s) => {
    const tab = s.terminals[id];
    if (!tab) return s;
    return { terminals: { ...s.terminals, [id]: { ...tab, alive } } };
  }),
```

- [ ] **Step 2: Build client to verify types**

```bash
npx tsc -p client/tsconfig.json --noEmit
```

Expected: No new errors

- [ ] **Step 3: Commit**

```bash
git add client/src/store.ts
git commit -m "feat: add multi-terminal tab state to store"
```

---

### Task 6: WebSocket client — handle new terminal events

**Files:**
- Modify: `client/src/ws-client.ts:778-794`

- [ ] **Step 1: Add new terminal event handlers**

In `client/src/ws-client.ts`, after the existing `terminal:exit` handler (around line 794), add:

```typescript
case "terminal:created": {
  const { terminalId, name, createdBy } = data as any;
  useOfficeStore.getState().addTerminalTab({
    id: terminalId,
    name,
    createdBy,
    alive: true,
  });
  break;
}
case "terminal:closed": {
  const { terminalId } = data as any;
  useOfficeStore.getState().setTerminalAlive(terminalId, false);
  break;
}
// terminal:data is handled directly by XTerminal component via WS listener
```

Keep the existing `terminal:output` and `terminal:exit` handlers — they support the legacy `/exec` endpoint.

- [ ] **Step 2: Verify build**

```bash
npx tsc -p client/tsconfig.json --noEmit
```

Expected: No new errors

- [ ] **Step 3: Commit**

```bash
git add client/src/ws-client.ts
git commit -m "feat: handle multi-terminal WS events in client"
```

---

### Task 7: XTerminal component

**Files:**
- Create: `client/src/components/XTerminal.tsx`

- [ ] **Step 1: Create XTerminal.tsx**

```typescript
import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { useOfficeStore } from "../store";

const THEME_PIXELART = {
  background: "#2a1f1a",
  foreground: "#e8d5b0",
  cursor: "#c4956a",
  selectionBackground: "rgba(196,149,106,0.3)",
  black: "#1a1410", red: "#c75050", green: "#6aaa64",
  yellow: "#c4956a", blue: "#5b8fb9", magenta: "#a06090",
  cyan: "#5baaaa", white: "#e8d5b0",
  brightBlack: "#4a3a2a", brightRed: "#e57373", brightGreen: "#81c784",
  brightYellow: "#e8c170", brightBlue: "#7bb5d4", brightMagenta: "#c080b0",
  brightCyan: "#80cccc", brightWhite: "#f5ead0",
};

const THEME_MINIMAL = {
  background: "#0d1117",
  foreground: "#c9d1d9",
  cursor: "#58a6ff",
  selectionBackground: "rgba(88,166,255,0.2)",
  black: "#0d1117", red: "#ff7b72", green: "#7ee787",
  yellow: "#d29922", blue: "#58a6ff", magenta: "#bc8cff",
  cyan: "#39c5cf", white: "#c9d1d9",
  brightBlack: "#484f58", brightRed: "#ffa198", brightGreen: "#aff5b4",
  brightYellow: "#e3b341", brightBlue: "#79c0ff", brightMagenta: "#d2a8ff",
  brightCyan: "#56d4dd", brightWhite: "#f0f6fc",
};

interface XTerminalProps {
  terminalId: string;
  active: boolean; // whether this tab is visible
}

export function XTerminal({ terminalId, active }: XTerminalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsListenerRef = useRef<((ev: MessageEvent) => void) | null>(null);
  const theme = useOfficeStore((s) => s.theme);

  useEffect(() => {
    if (!containerRef.current) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
      theme: theme === "pixelart" ? THEME_PIXELART : THEME_MINIMAL,
      scrollback: 5000,
      convertEol: true,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(containerRef.current);
    fitAddon.fit();

    termRef.current = term;
    fitRef.current = fitAddon;

    // Helper: get current WS (handles reconnection)
    const getWs = () => (window as any).__oficina_ws as WebSocket | undefined;

    // Send input to server via WebSocket
    term.onData((data) => {
      const ws = getWs();
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "terminal:input", terminalId, data }));
      }
    });

    // Listen for output from server — re-attaches on reconnection
    const handler = (ev: MessageEvent) => {
      if (typeof ev.data !== "string") return;
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "terminal:data" && msg.terminalId === terminalId) {
          term.write(msg.data);
        }
      } catch { /* binary or unparseable */ }
    };
    wsListenerRef.current = handler;

    // Attach listener and handle reconnection via polling
    let currentWs: WebSocket | null = null;
    const attachWsListener = () => {
      const ws = getWs();
      if (ws && ws !== currentWs) {
        currentWs?.removeEventListener("message", handler);
        ws.addEventListener("message", handler);
        currentWs = ws;
      }
    };
    attachWsListener();
    const wsCheckInterval = setInterval(attachWsListener, 1000);

    // Fetch scrollback for reconnection
    fetch(`/api/terminal/${terminalId}/scrollback`)
      .then((r) => r.json())
      .then((d) => { if (d.data) term.write(d.data); })
      .catch(() => {});

    // Resize handling
    const resizeObserver = new ResizeObserver(() => {
      fitAddon.fit();
      const ws = getWs();
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: "terminal:resize", terminalId,
          cols: term.cols, rows: term.rows,
        }));
      }
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      clearInterval(wsCheckInterval);
      resizeObserver.disconnect();
      currentWs?.removeEventListener("message", handler);
      term.dispose();
    };
  }, [terminalId]);

  // Update theme without remounting
  useEffect(() => {
    termRef.current?.options && (termRef.current.options.theme =
      theme === "pixelart" ? THEME_PIXELART : THEME_MINIMAL);
  }, [theme]);

  // Re-fit when tab becomes active
  useEffect(() => {
    if (active) {
      setTimeout(() => {
        fitRef.current?.fit();
        termRef.current?.focus();
      }, 50);
    }
  }, [active]);

  return (
    <div
      ref={containerRef}
      style={{ width: "100%", height: "100%", overflow: "hidden" }}
    />
  );
}
```

- [ ] **Step 2: Verify types**

```bash
npx tsc -p client/tsconfig.json --noEmit
```

- [ ] **Step 3: Commit**

```bash
git add client/src/components/XTerminal.tsx
git commit -m "feat: add XTerminal component with xterm.js"
```

---

### Task 8: TerminalTabs component (replaces TerminalPanel)

**Files:**
- Create: `client/src/components/TerminalTabs.tsx`
- Delete: `client/src/components/TerminalPanel.tsx`
- Modify: `client/src/components/MainPanel.tsx`

- [ ] **Step 1: Create TerminalTabs.tsx**

```typescript
import { useEffect } from "react";
import { useOfficeStore } from "../store";
import { XTerminal } from "./XTerminal";
import { panelStyle, insetStyle } from "../styles/themeStyles";
import "./rpg-chat.css";

export function TerminalTabs() {
  const theme = useOfficeStore((s) => s.theme);
  const terminals = useOfficeStore((s) => s.terminals);
  const activeTerminalId = useOfficeStore((s) => s.activeTerminalId);
  const setActiveTerminalId = useOfficeStore((s) => s.setActiveTerminalId);
  const removeTerminalTab = useOfficeStore((s) => s.removeTerminalTab);
  const projectPath = useOfficeStore((s) => s.projectPath);

  const tabList = Object.values(terminals);

  const btnCls = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  // Auto-create first terminal if none exist
  useEffect(() => {
    if (tabList.length === 0 && projectPath) {
      handleNewTerminal();
    }
  }, [projectPath]);

  const handleNewTerminal = async () => {
    try {
      const res = await fetch("/api/terminal/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: `Terminal ${tabList.length + 1}`, createdBy: "user" }),
      });
      const data = await res.json();
      if (data.error) console.error("[terminal]", data.error);
      // Tab is added via WS event terminal:created
    } catch (err) {
      console.error("[terminal] Failed to create:", err);
    }
  };

  const handleCloseTerminal = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await fetch(`/api/terminal/${id}`, { method: "DELETE" });
    removeTerminalTab(id);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", ...panelStyle(theme) }}>
      {/* Tab bar */}
      <div style={{
        display: "flex", alignItems: "center", gap: 4,
        padding: "4px 8px", borderBottom: "1px solid var(--color-border-default)",
        flexShrink: 0, overflowX: "auto",
      }}>
        {tabList.map((tab) => (
          <div key={tab.id} style={{ display: "flex", alignItems: "center" }}>
            <button
              className={btnCls}
              onClick={() => setActiveTerminalId(tab.id)}
              style={{
                fontSize: "var(--font-size-sm)",
                padding: "2px 8px",
                opacity: activeTerminalId === tab.id ? 1 : 0.6,
                borderBottom: activeTerminalId === tab.id ? "2px solid var(--color-accent)" : "2px solid transparent",
              }}
            >
              {tab.alive ? "●" : "○"} {tab.name}
            </button>
            <button
              onClick={(e) => handleCloseTerminal(tab.id, e)}
              style={{
                background: "none", border: "none", color: "var(--color-text-muted)",
                cursor: "pointer", fontSize: 11, padding: "0 4px", lineHeight: 1,
              }}
              title="Cerrar terminal"
            >
              x
            </button>
          </div>
        ))}
        <button
          className={btnCls}
          onClick={handleNewTerminal}
          style={{ fontSize: "var(--font-size-sm)", padding: "2px 8px" }}
          title="Nueva terminal"
        >
          +
        </button>
      </div>

      {/* Terminal content */}
      <div style={{ flex: 1, position: "relative", ...insetStyle(theme) }}>
        {tabList.map((tab) => (
          <div
            key={tab.id}
            style={{
              position: "absolute", inset: 0,
              display: activeTerminalId === tab.id ? "block" : "none",
            }}
          >
            <XTerminal terminalId={tab.id} active={activeTerminalId === tab.id} />
          </div>
        ))}
        {tabList.length === 0 && (
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            height: "100%", color: "var(--color-text-muted)",
          }}>
            No hay terminales activas
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Update MainPanel to use TerminalTabs**

In `client/src/components/MainPanel.tsx`:

Replace the import:
```typescript
// Old:
import { TerminalPanel } from "./TerminalPanel";
// New:
import { TerminalTabs } from "./TerminalTabs";
```

Replace the render (find `case "terminal":` in the renderContent function or the sidebar section rendering):
```typescript
// Old:
<TerminalPanel />
// New:
<TerminalTabs />
```

- [ ] **Step 3: Delete old TerminalPanel.tsx**

```bash
rm client/src/components/TerminalPanel.tsx
```

- [ ] **Step 4: Verify build**

```bash
npx tsc -p client/tsconfig.json --noEmit
```

Expected: No errors (TerminalPanel is only imported in MainPanel, which we just updated)

- [ ] **Step 5: Commit**

```bash
git add client/src/components/TerminalTabs.tsx client/src/components/MainPanel.tsx
git rm client/src/components/TerminalPanel.tsx
git commit -m "feat: replace TerminalPanel with multi-tab TerminalTabs + XTerminal"
```

---

### Task 9: Expose WebSocket reference for XTerminal

**Files:**
- Modify: `client/src/ws-client.ts`

The `XTerminal` component needs direct access to the WebSocket to send input and listen for output. The current WS client creates the socket internally.

- [ ] **Step 1: Expose WS on window**

In `client/src/ws-client.ts`, find where the WebSocket is created (around line 52-60, inside `connectWS`). After `ws = new WebSocket(...)`:

```typescript
// Expose for XTerminal direct access
(window as any).__oficina_ws = ws;
```

Also clear it on close:
```typescript
ws.addEventListener("close", () => {
  (window as any).__oficina_ws = null;
  // ... existing close handler
});
```

- [ ] **Step 2: Commit**

```bash
git add client/src/ws-client.ts
git commit -m "feat: expose WebSocket reference for terminal direct I/O"
```

---

### Task 10: Batch terminal output for remote performance

**Files:**
- Modify: `server/src/pty-manager.ts`

- [ ] **Step 1: Add output batching**

In `pty-manager.ts`, modify the `createTerminal` function's `ptyProcess.onData` handler to batch output in ~50ms windows:

Replace the direct `onData` callback setup:
```typescript
// Batched output for performance (especially over tunnel)
let outputBuffer = "";
let flushTimer: ReturnType<typeof setTimeout> | null = null;

ptyProcess.onData((data) => {
  // Scrollback
  scrollback += data;
  if (scrollback.length > SCROLLBACK_SIZE) {
    scrollback = scrollback.slice(-SCROLLBACK_SIZE);
  }

  // Batch output
  outputBuffer += data;
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      opts.onData?.(outputBuffer);
      outputBuffer = "";
      flushTimer = null;
    }, 50);
  }
});
```

- [ ] **Step 2: Verify build**

```bash
npm run build -w server
```

- [ ] **Step 3: Commit**

```bash
git add server/src/pty-manager.ts
git commit -m "perf: batch PTY output in 50ms windows for remote performance"
```

---

### Task 11: Bundle server with node-pty external

**Files:**
- Modify: `scripts/bundle-server.mjs`
- Modify: `src-tauri/tauri.conf.json`
- Modify: `.github/workflows/build-tauri.yml`

- [ ] **Step 1: Add node-pty to esbuild externals**

In `scripts/bundle-server.mjs`, find the `external` array in the esbuild config (around line 12-14). Add `"node-pty"`:

```javascript
external: [
  "canvas",
  "@anthropic-ai/claude-agent-sdk",
  "node-pty",  // Native module — must be resolved at runtime
],
```

- [ ] **Step 2: Copy node-pty native binary in bundle script**

First, add `existsSync` to the `fs` import at line 2:
```javascript
import { cpSync, mkdirSync, existsSync } from "fs";
```

Then after the existing "Copy SDK" section (around line 33), add:

```javascript
// Copy node-pty native module
const ptySource = join("node_modules", "node-pty");
const ptyDest = join("src-tauri", "binaries", "node_modules", "node-pty");
if (existsSync(ptySource)) {
  cpSync(ptySource, ptyDest, { recursive: true });
  console.log("Copied node-pty to binaries/node_modules/node-pty");
} else {
  console.warn("node-pty not found — terminal will use fallback mode");
}
```

- [ ] **Step 3: Update tauri.conf.json resources**

In `src-tauri/tauri.conf.json`, the resources already include `"binaries/node_modules/**/*"` so node-pty will be picked up automatically. No change needed.

- [ ] **Step 4: Update GitHub Actions workflow**

In `.github/workflows/build-tauri.yml`, add build tools for node-pty compilation. After the "Install Linux dependencies" step, add:

```yaml
      - name: Install node-pty build dependencies (Linux)
        if: matrix.platform == 'ubuntu-22.04'
        run: |
          sudo apt-get install -y python3 make g++
```

For macOS and Windows, the default toolchains already include what node-pty needs.

**Cross-architecture note for macOS:** The CI matrix builds both `aarch64-apple-darwin` and `x86_64-apple-darwin` on `macos-latest` (arm64). `npm install` compiles node-pty for the host arch (arm64). For the x86_64 target, add a step to rebuild node-pty:

```yaml
      - name: Rebuild node-pty for target architecture (macOS cross)
        if: matrix.platform == 'macos-latest' && contains(matrix.args, 'x86_64')
        run: |
          npm rebuild node-pty --arch=x64 -w server
```

- [ ] **Step 5: Verify local build**

```bash
node scripts/bundle-server.mjs
```

Expected: Outputs "Copied node-pty to binaries/node_modules/node-pty"

- [ ] **Step 6: Commit**

```bash
git add scripts/bundle-server.mjs .github/workflows/build-tauri.yml
git commit -m "build: add node-pty to Tauri bundle and CI workflow"
```

---

**Note:** Task 12 (graceful fallback) was merged into Task 3 — `pty-manager.ts` already uses dynamic import and `isPtyAvailable()`. The `/api/terminal/capabilities` endpoint is included in `pty-routes.ts` (Task 4). The `TerminalTabs.tsx` component (Task 8) should check capabilities on mount and show a "Terminal interactiva no disponible" message if `!ptyAvailable`.

---

### Task 12: Integration test — full flow

**Files:**
- No new files, manual testing

- [ ] **Step 1: Start dev server**

```bash
npm run dev
```

- [ ] **Step 2: Test manual terminal creation**

1. Click Terminal in sidebar
2. Verify first terminal auto-creates
3. Type `echo hello` → see output
4. Click "+" → second terminal opens
5. Type `ls` in second terminal → see output
6. Close first terminal (x) → verify it disappears
7. Switch themes → verify xterm.js re-themes

- [ ] **Step 3: Test remote access**

1. Start tunnel (from toolbar)
2. Open tunnel URL on phone/other device
3. Click Terminal → verify terminal works over tunnel
4. Type commands → verify output appears

- [ ] **Step 4: Test legacy /exec still works**

```bash
curl -X POST http://localhost:4800/api/terminal/exec \
  -H "Content-Type: application/json" \
  -d '{"command":"echo test"}' \
  --data-urlencode "project=$(pwd)"
```

Expected: Returns 200, WS broadcasts terminal:output event

- [ ] **Step 5: Verify Tauri build**

```bash
npm run build && node scripts/bundle-server.mjs
```

Expected: No errors, node-pty copied to binaries

- [ ] **Step 6: Commit final state if needed**

```bash
git add -A && git commit -m "test: verify multi-terminal integration"
```
