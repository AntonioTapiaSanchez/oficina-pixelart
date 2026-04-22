import { spawn, execSync, type ChildProcess } from "node:child_process";
import { writeFileSync, readFileSync, unlinkSync, existsSync } from "node:fs";
import { broadcast } from "./ws.js";
import { revokeAccessCode } from "./remote-auth.js";

function findCloudflared(): string {
  // Try common paths since desktop apps don't inherit shell PATH
  const candidates = [
    "cloudflared",
    "/opt/homebrew/bin/cloudflared",
    "/usr/local/bin/cloudflared",
    "/usr/bin/cloudflared",
  ];
  for (const c of candidates) {
    try {
      execSync(`${c} --version`, { stdio: "ignore" });
      return c;
    } catch {}
  }
  throw new Error("cloudflared not found. Install: brew install cloudflared");
}

const PID_FILE = "/tmp/oficina-tunnel.pid";
let tunnelProcess: ChildProcess | null = null;
let tunnelUrl: string | null = null;

export function parseTunnelUrl(output: string): string | null {
  // cloudflared quick tunnels produce URLs like https://random-words.trycloudflare.com
  // Named tunnels produce URLs like https://name.cfargotunnel.com or custom domains.
  // We must NOT match cloudflare.com docs/marketing URLs that cloudflared prints on startup.
  const match = output.match(/https:\/\/[a-zA-Z0-9\-]+\.trycloudflare\.com/);
  if (match) return match[0];
  // Fallback: named tunnel with custom domain — match "INF |  https://..." log lines
  const namedMatch = output.match(/INF\s+\|\s+(https:\/\/[a-zA-Z0-9\-]+\.[a-zA-Z0-9.\-]+)/);
  return namedMatch ? namedMatch[1] : null;
}

export async function startTunnel(port: number): Promise<{ url: string }> {
  if (tunnelProcess) throw new Error("Tunnel already running");
  cleanupStaleTunnel();

  return new Promise((resolve, reject) => {
    const bin = findCloudflared();
    const proc = spawn(bin, ["tunnel", "--url", `http://localhost:${port}`], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    tunnelProcess = proc;
    writeFileSync(PID_FILE, String(proc.pid));

    let resolved = false;
    const timeout = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        reject(new Error("Tunnel startup timed out (30s)"));
        stopTunnel();
      }
    }, 30000);

    const handleOutput = (data: Buffer) => {
      const line = data.toString();
      if (!resolved) {
        const url = parseTunnelUrl(line);
        if (url) {
          resolved = true;
          clearTimeout(timeout);
          tunnelUrl = url;
          broadcast({ type: "tunnel:started", url } as any);
          resolve({ url });
        }
      }
    };
    proc.stdout?.on("data", handleOutput);
    proc.stderr?.on("data", handleOutput);

    proc.on("error", (err) => {
      if (!resolved) {
        resolved = true;
        clearTimeout(timeout);
        reject(
          new Error(
            `cloudflared not found: ${err.message}. Install from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/`
          )
        );
      }
    });

    proc.on("exit", (code) => {
      tunnelProcess = null;
      tunnelUrl = null;
      cleanupPidFile();
      if (!resolved) {
        resolved = true;
        clearTimeout(timeout);
        reject(new Error(`cloudflared exited with code ${code}`));
      } else {
        broadcast({ type: "tunnel:stopped" } as any);
      }
    });
  });
}

export function stopTunnel(): void {
  if (tunnelProcess) {
    tunnelProcess.kill("SIGTERM");
    tunnelProcess = null;
    tunnelUrl = null;
    cleanupPidFile();
    revokeAccessCode();
    broadcast({ type: "tunnel:stopped" } as any);
  }
}

export function getTunnelStatus(): { active: boolean; url: string | null } {
  return { active: tunnelProcess !== null, url: tunnelUrl };
}

function cleanupStaleTunnel(): void {
  if (existsSync(PID_FILE)) {
    try {
      const pid = parseInt(readFileSync(PID_FILE, "utf8"), 10);
      process.kill(pid, "SIGTERM");
    } catch {}
    cleanupPidFile();
  }
}

function cleanupPidFile(): void {
  try {
    if (existsSync(PID_FILE)) unlinkSync(PID_FILE);
  } catch {}
}

export function registerShutdownHandlers(): void {
  const cleanup = () => {
    stopTunnel();
    process.exit(0);
  };
  process.on("SIGTERM", cleanup);
  process.on("SIGINT", cleanup);
}
