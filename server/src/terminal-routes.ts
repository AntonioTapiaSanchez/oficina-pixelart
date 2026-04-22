import { Router } from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { broadcast } from "./ws.js";

const DANGEROUS_PATTERNS = [
  /\brm\s+-rf\s+\//,
  /\bsudo\b/,
  /\bmkfs\b/,
  /\bdd\s+if=/,
  /\b>\s*\/dev\/sd/,
];

let activeProcess: ChildProcess | null = null;

export function createTerminalRoutes(): Router {
  const router = Router();

  router.post("/api/terminal/exec", (req, res) => {
    const { command } = req.body as { command?: string };
    const projectPath = req.query.project as string;

    if (!command || !command.trim()) {
      res.status(400).json({ error: "Command is required" });
      return;
    }

    if (DANGEROUS_PATTERNS.some((p) => p.test(command))) {
      res.status(400).json({ error: "Command blocked for safety" });
      return;
    }

    if (activeProcess) {
      activeProcess.kill("SIGTERM");
      activeProcess = null;
    }

    const cwd = projectPath || process.cwd();
    const proc = spawn("sh", ["-c", command], { cwd, env: { ...process.env } });
    activeProcess = proc;

    broadcast({ type: "terminal:output", line: `$ ${command}`, lineType: "command" });

    proc.stdout?.on("data", (data: Buffer) => {
      broadcast({ type: "terminal:output", line: data.toString(), lineType: "stdout" });
    });

    proc.stderr?.on("data", (data: Buffer) => {
      broadcast({ type: "terminal:output", line: data.toString(), lineType: "stderr" });
    });

    proc.on("close", (code) => {
      if (activeProcess === proc) activeProcess = null;
      broadcast({ type: "terminal:exit", code });
    });

    proc.on("error", (err) => {
      if (activeProcess === proc) activeProcess = null;
      broadcast({ type: "terminal:output", line: `Error: ${err.message}`, lineType: "stderr" });
      broadcast({ type: "terminal:exit", code: 1 });
    });

    res.json({ ok: true });
  });

  router.post("/api/terminal/kill", (_req, res) => {
    if (activeProcess) {
      activeProcess.kill("SIGTERM");
      activeProcess = null;
      res.json({ ok: true });
    } else {
      res.json({ ok: true, message: "No active process" });
    }
  });

  return router;
}
