import { Router } from "express";
import { execSync, execFileSync } from "child_process";
import { writeFileSync, unlinkSync, readFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { randomBytes } from "crypto";
import type { GitFileStatus, DiffHunk, DiffDetail } from "@oficina/shared";
import { getState } from "./state.js";

// ─── Conflict codes ─────────────────────────────────────
const CONFLICT_CODES = new Set(["UU", "AA", "DD", "AU", "UA", "DU", "UD"]);

// ─── Parse git status --porcelain output ────────────────

export function parseEnhancedStatus(porcelain: string): {
  staged: GitFileStatus[];
  unstaged: GitFileStatus[];
  untracked: GitFileStatus[];
  conflicts: GitFileStatus[];
} {
  const staged: GitFileStatus[] = [];
  const unstaged: GitFileStatus[] = [];
  const untracked: GitFileStatus[] = [];
  const conflicts: GitFileStatus[] = [];

  const lines = porcelain.split("\n").filter(Boolean);

  for (const line of lines) {
    if (line.length < 4) continue; // minimum: "XY f"

    const x = line[0]; // index status
    const y = line[1]; // worktree status
    const xy = x + y;
    const filePath = line.slice(3);

    // Conflict codes
    if (CONFLICT_CODES.has(xy)) {
      conflicts.push({ path: filePath, status: xy, staged: false });
      continue;
    }

    // Untracked
    if (xy === "??") {
      untracked.push({ path: filePath, status: "?", staged: false });
      continue;
    }

    // Staged: X is not space, not ?
    if (x !== " " && x !== "?") {
      staged.push({ path: filePath, status: x, staged: true });
    }

    // Unstaged: Y is not space, not ?
    if (y !== " " && y !== "?") {
      unstaged.push({ path: filePath, status: y, staged: false });
    }
  }

  return { staged, unstaged, untracked, conflicts };
}

// ─── Parse diff into hunks ──────────────────────────────

function parseDiffIntoHunks(diffOutput: string): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  let currentHunk: DiffHunk | null = null;
  let hunkIndex = 0;

  for (const line of diffOutput.split("\n")) {
    if (line.startsWith("@@")) {
      currentHunk = { index: hunkIndex++, header: line, lines: [] };
      hunks.push(currentHunk);
    } else if (currentHunk) {
      if (line.startsWith("+")) {
        currentHunk.lines.push({ type: "add", content: line.slice(1) });
      } else if (line.startsWith("-")) {
        currentHunk.lines.push({ type: "del", content: line.slice(1) });
      } else if (line.startsWith(" ")) {
        currentHunk.lines.push({ type: "context", content: line.slice(1) });
      }
      // Skip lines like "diff --git", "---", "+++", "\ No newline"
    }
  }

  return hunks;
}

// ─── Validate file path (prevent injection) ─────────────

function validateFilePath(file: string): boolean {
  if (!file || typeof file !== "string") return false;
  if (file.includes("..") || file.startsWith("/")) return false;
  return true;
}

// ─── Extract raw hunk text (header + lines) from raw diff ─

function extractRawHunks(rawDiff: string): { header: string; body: string }[] {
  const hunks: { header: string; body: string }[] = [];
  const lines = rawDiff.split("\n");
  let currentHeader = "";
  let currentBody: string[] = [];

  for (const line of lines) {
    if (line.startsWith("@@")) {
      if (currentHeader) {
        hunks.push({ header: currentHeader, body: currentBody.join("\n") });
      }
      currentHeader = line;
      currentBody = [];
    } else if (currentHeader) {
      // Only include diff content lines (starting with +, -, space, or backslash)
      if (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ") || line.startsWith("\\")) {
        currentBody.push(line);
      }
    }
  }

  if (currentHeader) {
    hunks.push({ header: currentHeader, body: currentBody.join("\n") });
  }

  return hunks;
}

// ─── Resolve conflict markers ───────────────────────────

function resolveConflictBoth(content: string): string {
  const lines = content.split("\n");
  const result: string[] = [];
  let inConflict = false;
  let section: "ours" | "theirs" | null = null;

  for (const line of lines) {
    if (line.startsWith("<<<<<<<")) {
      inConflict = true;
      section = "ours";
      continue;
    }
    if (line.startsWith("=======") && inConflict) {
      section = "theirs";
      continue;
    }
    if (line.startsWith(">>>>>>>") && inConflict) {
      inConflict = false;
      section = null;
      continue;
    }
    // Include both ours and theirs lines
    result.push(line);
  }

  return result.join("\n");
}

// ─── Routes ─────────────────────────────────────────────

export function createGitStagingRoutes(): Router {
  const router = Router();

  // GET /api/git/status — enhanced status
  router.get("/api/git/status", (_req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no project" }); return; }

    try {
      const cwd = state.path;
      const branch = execSync("git branch --show-current", { cwd, encoding: "utf-8" }).trim();
      const porcelain = execSync("git status --porcelain -uall", { cwd, encoding: "utf-8", maxBuffer: 5 * 1024 * 1024 });
      const parsed = parseEnhancedStatus(porcelain);
      const clean = parsed.staged.length + parsed.unstaged.length +
                    parsed.untracked.length + parsed.conflicts.length === 0;
      res.json({ branch, ...parsed, clean });
    } catch {
      res.json({ error: "not a git repo" });
    }
  });

  // GET /api/git/diff-detail — per-file diff with hunks
  router.get("/api/git/diff-detail", (req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no project" }); return; }

    const file = req.query.file as string;
    if (!validateFilePath(file)) {
      res.status(400).json({ error: "Invalid file path" });
      return;
    }

    const isStaged = req.query.staged === "true";
    const cwd = state.path;

    try {
      const args = isStaged
        ? ["diff", "--cached", "--", file]
        : ["diff", "--", file];
      const diffOutput = execFileSync("git", args, { cwd, encoding: "utf-8" });
      const hunks = parseDiffIntoHunks(diffOutput);
      const detail: DiffDetail = { filename: file, hunks };
      res.json(detail);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/git/stage-file
  router.post("/api/git/stage-file", (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }

    const { file } = req.body;
    if (!validateFilePath(file)) {
      res.status(400).json({ error: "Invalid file path" });
      return;
    }

    try {
      execFileSync("git", ["add", "--", file], { cwd: state.path });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/git/unstage-file
  router.post("/api/git/unstage-file", (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }

    const { file } = req.body;
    if (!validateFilePath(file)) {
      res.status(400).json({ error: "Invalid file path" });
      return;
    }

    try {
      execFileSync("git", ["reset", "HEAD", "--", file], { cwd: state.path });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/git/discard-file
  router.post("/api/git/discard-file", (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }

    const { file, untracked } = req.body;
    if (!validateFilePath(file)) {
      res.status(400).json({ error: "Invalid file path" });
      return;
    }

    try {
      if (untracked) {
        unlinkSync(join(state.path, file));
      } else {
        execFileSync("git", ["checkout", "--", file], { cwd: state.path });
      }
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/git/stage-hunk
  router.post("/api/git/stage-hunk", (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }

    const { file, hunkIndex } = req.body;
    if (!validateFilePath(file)) {
      res.status(400).json({ error: "Invalid file path" });
      return;
    }
    if (typeof hunkIndex !== "number") {
      res.status(400).json({ error: "hunkIndex required" });
      return;
    }

    const cwd = state.path;
    const tmpFile = join(tmpdir(), `oficina-patch-${randomBytes(8).toString("hex")}.patch`);

    try {
      const rawDiff = execFileSync("git", ["diff", "--", file], { cwd, encoding: "utf-8" });
      const rawHunks = extractRawHunks(rawDiff);

      if (hunkIndex < 0 || hunkIndex >= rawHunks.length) {
        res.status(400).json({ error: "hunkIndex out of range" });
        return;
      }

      const hunk = rawHunks[hunkIndex];
      const patch = `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n${hunk.header}\n${hunk.body}\n`;

      writeFileSync(tmpFile, patch);
      execSync(`git apply --cached "${tmpFile}"`, { cwd });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    } finally {
      try { unlinkSync(tmpFile); } catch {}
    }
  });

  // POST /api/git/unstage-hunk
  router.post("/api/git/unstage-hunk", (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }

    const { file, hunkIndex } = req.body;
    if (!validateFilePath(file)) {
      res.status(400).json({ error: "Invalid file path" });
      return;
    }
    if (typeof hunkIndex !== "number") {
      res.status(400).json({ error: "hunkIndex required" });
      return;
    }

    const cwd = state.path;
    const tmpFile = join(tmpdir(), `oficina-patch-${randomBytes(8).toString("hex")}.patch`);

    try {
      const rawDiff = execFileSync("git", ["diff", "--cached", "--", file], { cwd, encoding: "utf-8" });
      const rawHunks = extractRawHunks(rawDiff);

      if (hunkIndex < 0 || hunkIndex >= rawHunks.length) {
        res.status(400).json({ error: "hunkIndex out of range" });
        return;
      }

      const hunk = rawHunks[hunkIndex];
      const patch = `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n${hunk.header}\n${hunk.body}\n`;

      writeFileSync(tmpFile, patch);
      execSync(`git apply --cached -R "${tmpFile}"`, { cwd });
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    } finally {
      try { unlinkSync(tmpFile); } catch {}
    }
  });

  // GET /api/git/conflicts
  router.get("/api/git/conflicts", (_req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no project" }); return; }

    try {
      const porcelain = execSync("git status --porcelain", { cwd: state.path, encoding: "utf-8" });
      const parsed = parseEnhancedStatus(porcelain);
      res.json({ conflicts: parsed.conflicts });
    } catch {
      res.json({ conflicts: [] });
    }
  });

  // POST /api/git/resolve-conflict
  router.post("/api/git/resolve-conflict", (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }

    const { file, strategy, content } = req.body;
    if (!validateFilePath(file)) {
      res.status(400).json({ error: "Invalid file path" });
      return;
    }
    if (!strategy || !["ours", "theirs", "both", "custom"].includes(strategy)) {
      res.status(400).json({ error: "strategy must be ours, theirs, both, or custom" });
      return;
    }

    const cwd = state.path;

    try {
      if (strategy === "ours") {
        execFileSync("git", ["checkout", "--ours", "--", file], { cwd });
        execFileSync("git", ["add", "--", file], { cwd });
      } else if (strategy === "theirs") {
        execFileSync("git", ["checkout", "--theirs", "--", file], { cwd });
        execFileSync("git", ["add", "--", file], { cwd });
      } else if (strategy === "both") {
        const filePath = join(cwd, file);
        const fileContent = readFileSync(filePath, "utf-8");
        const resolved = resolveConflictBoth(fileContent);
        writeFileSync(filePath, resolved);
        execFileSync("git", ["add", "--", file], { cwd });
      } else if (strategy === "custom") {
        if (typeof content !== "string") {
          res.status(400).json({ error: "content required for custom strategy" });
          return;
        }
        const filePath = join(cwd, file);
        writeFileSync(filePath, content);
        execFileSync("git", ["add", "--", file], { cwd });
      }

      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}
