import { Router } from "express";
import { execSync } from "node:child_process";
// Note: execSync follows existing project pattern (routes.ts uses execSync throughout)

interface StashEntry {
  index: number;
  message: string;
  branch: string;
  date: string;
  fileCount: number;
}

function parseStashList(output: string): StashEntry[] {
  if (!output.trim()) return [];
  return output.trim().split("\n").map((line, i) => {
    const match = line.match(/^stash@\{(\d+)\}:\s*(?:On|WIP on)\s+(\S+?):\s*(.+)$/);
    return {
      index: match ? parseInt(match[1]) : i,
      branch: match ? match[2] : "unknown",
      message: match ? match[3] : line,
      date: "",
      fileCount: 0,
    };
  });
}

export function createStashRoutes(): Router {
  const router = Router();

  router.get("/api/git/stash/list", (req, res) => {
    const cwd = req.query.project as string || process.cwd();
    try {
      const output = execSync("git stash list", { cwd, encoding: "utf-8" });
      const stashes = parseStashList(output);
      for (const s of stashes) {
        try {
          s.date = execSync(`git log -1 --format=%ar stash@{${s.index}}`, { cwd, encoding: "utf-8" }).trim();
        } catch { /* ignore */ }
        try {
          const filesOut = execSync(`git stash show stash@{${s.index}} --name-only`, { cwd, encoding: "utf-8" }).trim();
          s.fileCount = filesOut ? filesOut.split("\n").length : 0;
        } catch { /* ignore */ }
      }
      res.json({ stashes });
    } catch {
      res.json({ stashes: [] });
    }
  });

  router.post("/api/git/stash/save", (req, res) => {
    const { message } = req.body as { message?: string };
    const cwd = req.query.project as string || process.cwd();
    try {
      const safeMsg = message ? message.replace(/[`$\\!"']/g, "") : "";
      const cmd = safeMsg ? `git stash push -m "${safeMsg}"` : "git stash push";
      const output = execSync(cmd, { cwd, encoding: "utf-8" });
      if (output.includes("No local changes")) {
        res.status(400).json({ error: "No hay cambios para guardar" });
        return;
      }
      res.json({ ok: true, output: output.trim() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post("/api/git/stash/apply", (req, res) => {
    const { index } = req.body as { index?: number };
    const cwd = req.query.project as string || process.cwd();
    const idx = index ?? 0;
    try {
      const output = execSync(`git stash pop stash@{${idx}}`, { cwd, encoding: "utf-8" });
      res.json({ ok: true, output: output.trim() });
    } catch (err: any) {
      res.status(500).json({ error: err.message, conflict: err.message.includes("CONFLICT") });
    }
  });

  router.post("/api/git/stash/drop", (req, res) => {
    const { index } = req.body as { index?: number };
    const cwd = req.query.project as string || process.cwd();
    const idx = index ?? 0;
    try {
      const output = execSync(`git stash drop stash@{${idx}}`, { cwd, encoding: "utf-8" });
      res.json({ ok: true, output: output.trim() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  router.get("/api/git/stash/show", (req, res) => {
    const index = parseInt(req.query.index as string) || 0;
    const cwd = req.query.project as string || process.cwd();
    try {
      const filesOutput = execSync(`git stash show stash@{${index}} --name-status`, { cwd, encoding: "utf-8" });
      const diffOutput = execSync(`git stash show stash@{${index}} -p`, { cwd, encoding: "utf-8" });
      const files = filesOutput.trim().split("\n").map((line) => {
        const [status, ...pathParts] = line.split("\t");
        return { status: status.trim(), path: pathParts.join("\t").trim() };
      });
      res.json({ files, diff: diffOutput });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
