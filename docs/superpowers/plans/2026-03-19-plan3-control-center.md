# Plan 3: Complete Control Center — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend Git capabilities (branches, log, stash), add test/build runner with real-time output, and improve diffs with inline view and per-file approval in agent chat.

**Architecture:** New server routes for git operations and command execution with streaming output via WebSocket. Client gets BuildPanel, BranchManager, CommitHistory, and InlineDiff components. Leverages existing `command-runner.ts` from Plan 2 for whitelisted commands.

**Tech Stack:** TypeScript, Express, child_process (spawn for streaming), WebSocket events, React components.

**Spec:** `docs/superpowers/specs/2026-03-19-oficina-completa-design.md` — Sections 4.1, 4.2, 4.3, 5.1

**Depends on:** Plan 2 (command-runner.ts for build/test execution)

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `server/src/engine/build-monitor.ts` | Spawns test/build processes, streams output via WebSocket, tracks pass/fail state |
| `client/src/components/BuildPanel.tsx` | Real-time test/build output viewer with run controls |
| `client/src/components/BranchManager.tsx` | Branch list, create, switch, merge, stash UI |
| `client/src/components/CommitHistory.tsx` | Scrollable git log with commit details |
| `client/src/components/InlineDiff.tsx` | Inline diff in agent chat with per-file approve/reject |

### Modified Files

| File | Changes |
|------|---------|
| `server/src/routes.ts` | Add git extended routes + build/test routes |
| `shared/src/types.ts` | Add build/test WSEvent variants |
| `client/src/store.ts` | Add build slice (status, output buffer) |
| `client/src/ws-client.ts` | Add build/test event handlers |
| `client/src/components/MainPanel.tsx` | Add "Build" tab |
| `client/src/components/GitPanel.tsx` | Integrate BranchManager and CommitHistory |
| `client/src/components/AgentTab.tsx` | Integrate InlineDiff for file changes |

---

### Task 1: Build Monitor (Server)

**Files:**
- Create: `server/src/engine/build-monitor.ts`
- Create: `server/tests/engine/build-monitor.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// server/tests/engine/build-monitor.test.ts
import { describe, it, expect, vi } from "vitest";
import { BuildMonitor } from "../../src/engine/build-monitor.js";

describe("BuildMonitor", () => {
  it("initializes with unknown status", () => {
    const monitor = new BuildMonitor();
    expect(monitor.getStatus()).toEqual({ test: "unknown", build: "unknown" });
  });

  it("updates status after test run", () => {
    const monitor = new BuildMonitor();
    monitor.setTestResult(true);
    expect(monitor.getStatus().test).toBe("passing");
    monitor.setTestResult(false);
    expect(monitor.getStatus().test).toBe("failing");
  });

  it("updates status after build run", () => {
    const monitor = new BuildMonitor();
    monitor.setBuildResult(true);
    expect(monitor.getStatus().build).toBe("passing");
  });

  it("tracks running state", () => {
    const monitor = new BuildMonitor();
    monitor.setRunning("test");
    expect(monitor.getStatus().test).toBe("running");
    monitor.setTestResult(true);
    expect(monitor.getStatus().test).toBe("passing");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/build-monitor.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement build-monitor**

```typescript
// server/src/engine/build-monitor.ts
import { spawn, type ChildProcess } from "child_process";
import { isCommandAllowed, DEFAULT_WHITELIST } from "./command-runner.js";

export type BuildState = "unknown" | "running" | "passing" | "failing";

export interface BuildStatus {
  test: BuildState;
  build: BuildState;
}

export type OutputCallback = (line: string) => void;
export type StatusCallback = (status: BuildStatus) => void;

export class BuildMonitor {
  private status: BuildStatus = { test: "unknown", build: "unknown" };
  private activeProcess: ChildProcess | null = null;

  getStatus(): BuildStatus {
    return { ...this.status };
  }

  setTestResult(passed: boolean): void {
    this.status.test = passed ? "passing" : "failing";
  }

  setBuildResult(passed: boolean): void {
    this.status.build = passed ? "passing" : "failing";
  }

  setRunning(type: "test" | "build"): void {
    this.status[type] = "running";
  }

  async runCommand(
    command: string,
    cwd: string,
    whitelist: string[],
    onOutput: OutputCallback,
    onStatus: StatusCallback,
    type: "test" | "build",
  ): Promise<{ exitCode: number }> {
    if (!isCommandAllowed(command, whitelist)) {
      onOutput(`Error: command not allowed: "${command}"`);
      return { exitCode: -1 };
    }

    this.setRunning(type);
    onStatus(this.getStatus());

    return new Promise((resolve) => {
      const [cmd, ...args] = command.split(" ");
      const proc = spawn(cmd, args, {
        cwd,
        shell: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      this.activeProcess = proc;

      proc.stdout?.on("data", (chunk: Buffer) => {
        const lines = chunk.toString().split("\n");
        for (const line of lines) {
          if (line.trim()) onOutput(line);
        }
      });

      proc.stderr?.on("data", (chunk: Buffer) => {
        const lines = chunk.toString().split("\n");
        for (const line of lines) {
          if (line.trim()) onOutput(line);
        }
      });

      proc.on("close", (code) => {
        this.activeProcess = null;
        const exitCode = code ?? 1;
        if (type === "test") this.setTestResult(exitCode === 0);
        else this.setBuildResult(exitCode === 0);
        onStatus(this.getStatus());
        resolve({ exitCode });
      });

      proc.on("error", (err) => {
        this.activeProcess = null;
        onOutput(`Error: ${err.message}`);
        if (type === "test") this.setTestResult(false);
        else this.setBuildResult(false);
        onStatus(this.getStatus());
        resolve({ exitCode: 1 });
      });
    });
  }

  stop(): void {
    if (this.activeProcess) {
      this.activeProcess.kill("SIGTERM");
      this.activeProcess = null;
    }
  }
}
```

- [ ] **Step 4: Export, run tests, commit**

Add to `server/src/engine/index.ts`: `export { BuildMonitor } from "./build-monitor.js";`

Run: `npm test -w server -- --run server/tests/engine/build-monitor.test.ts`
Expected: All 4 tests PASS.

```bash
git add server/src/engine/build-monitor.ts server/tests/engine/build-monitor.test.ts server/src/engine/index.ts
git commit -m "feat: implement BuildMonitor for tracking test/build status with streaming"
```

---

### Task 2: Build/Test WSEvent Types

**Files:**
- Modify: `shared/src/types.ts`

- [ ] **Step 1: Add build/test events to WSEvent union**

```typescript
  | { type: "build:status"; test: string; build: string }
  | { type: "test:output"; line: string }
  | { type: "test:result"; passed: boolean; exitCode: number }
  | { type: "build:output"; line: string }
  | { type: "build:result"; passed: boolean; exitCode: number }
```

- [ ] **Step 2: Build shared, commit**

Run: `npm run build -w shared`

```bash
git add shared/src/types.ts
git commit -m "feat: add build/test WebSocket event types"
```

---

### Task 3: Build/Test API Routes

**Files:**
- Modify: `server/src/routes.ts`

- [ ] **Step 1: Add build monitor instance and routes**

Add near the top of routes setup:
```typescript
import { BuildMonitor } from "./engine/index.js";
const buildMonitor = new BuildMonitor();
```

Add routes:
```typescript
// ─── Build & Test Routes ─────────────────────────────────

app.post("/api/run/test", async (req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });

  const { file } = req.body; // optional specific file
  let command = "npm test";
  if (file) command = `npx vitest run ${file}`;

  // Read custom whitelist from office config
  const whitelist = [...DEFAULT_WHITELIST]; // TODO: extend with config.allowedCommands

  buildMonitor.runCommand(
    command,
    state.path,
    whitelist,
    (line) => broadcast({ type: "test:output", line } as any),
    (status) => broadcast({ type: "build:status", ...status } as any),
    "test",
  ).then(({ exitCode }) => {
    broadcast({ type: "test:result", passed: exitCode === 0, exitCode } as any);
  });

  return res.json({ ok: true, command });
});

app.post("/api/run/build", async (_req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });

  const whitelist = [...DEFAULT_WHITELIST];

  buildMonitor.runCommand(
    "npm run build",
    state.path,
    whitelist,
    (line) => broadcast({ type: "build:output", line } as any),
    (status) => broadcast({ type: "build:status", ...status } as any),
    "build",
  ).then(({ exitCode }) => {
    broadcast({ type: "build:result", passed: exitCode === 0, exitCode } as any);
  });

  return res.json({ ok: true });
});

app.get("/api/run/status", async (_req, res) => {
  return res.json(buildMonitor.getStatus());
});

app.post("/api/run/stop", async (_req, res) => {
  buildMonitor.stop();
  return res.json({ ok: true });
});
```

- [ ] **Step 2: Add import for DEFAULT_WHITELIST**

```typescript
import { DEFAULT_WHITELIST } from "./engine/index.js";
```

- [ ] **Step 3: Build, commit**

Run: `npm run build -w server`

```bash
git add server/src/routes.ts
git commit -m "feat: add build/test API routes with streaming output"
```

---

### Task 4: Extended Git Routes

**Files:**
- Modify: `server/src/routes.ts`

- [ ] **Step 1: Add extended git routes**

```typescript
// ─── Git Extended Routes ─────────────────────────────────

app.get("/api/git/branches", async (_req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });
  try {
    const current = execSync("git branch --show-current", { cwd: state.path, encoding: "utf-8" }).trim();
    const all = execSync("git branch --format='%(refname:short)'", { cwd: state.path, encoding: "utf-8" })
      .trim().split("\n").filter(Boolean);
    return res.json({ current, branches: all });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post("/api/git/branch", async (req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });
  const { name, action } = req.body; // action: "create" | "switch"
  // Sanitize branch name — only allow alphanumeric, hyphens, underscores, slashes, dots
  if (!/^[a-zA-Z0-9\-_./]+$/.test(name)) {
    return res.status(400).json({ error: "Invalid branch name" });
  }
  try {
    if (action === "create") {
      execFileSync("git", ["checkout", "-b", name], { cwd: state.path, encoding: "utf-8" });
    } else {
      execFileSync("git", ["checkout", name], { cwd: state.path, encoding: "utf-8" });
    }
    return res.json({ ok: true });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post("/api/git/merge", async (req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });
  const { branch } = req.body;
  try {
    const output = execSync(`git merge ${branch}`, { cwd: state.path, encoding: "utf-8" });
    return res.json({ ok: true, output });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.get("/api/git/log", async (req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });
  const limit = Number(req.query.limit) || 20;
  try {
    const log = execSync(
      `git log --oneline --format='{"hash":"%h","message":"%s","author":"%an","date":"%ci"}' -${limit}`,
      { cwd: state.path, encoding: "utf-8" },
    );
    const commits = log.trim().split("\n").filter(Boolean).map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
    return res.json({ commits });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post("/api/git/stash", async (req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });
  const { action } = req.body; // "push" | "pop" | "list"
  try {
    if (action === "list") {
      const list = execSync("git stash list", { cwd: state.path, encoding: "utf-8" });
      return res.json({ stashes: list.trim().split("\n").filter(Boolean) });
    }
    const output = execSync(`git stash ${action}`, { cwd: state.path, encoding: "utf-8" });
    return res.json({ ok: true, output });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});
```

- [ ] **Step 2: Ensure execSync is imported**

Ensure both `execSync` and `execFileSync` are imported:
```typescript
import { execSync, execFileSync } from "child_process";
```

- [ ] **Step 3: Build, commit**

Run: `npm run build -w server`

```bash
git add server/src/routes.ts
git commit -m "feat: add extended git routes (branches, log, merge, stash)"
```

---

### Task 5: Client Store — Build Slice

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add build state**

Add to `OfficeStore` interface:
```typescript
  // Build & Tests
  buildStatus: { test: string; build: string };
  testOutput: string[];
  buildOutput: string[];
  setBuildStatus: (status: { test: string; build: string }) => void;
  appendTestOutput: (line: string) => void;
  appendBuildOutput: (line: string) => void;
  clearTestOutput: () => void;
  clearBuildOutput: () => void;
```

Add to store:
```typescript
  buildStatus: { test: "unknown", build: "unknown" },
  testOutput: [],
  buildOutput: [],
  setBuildStatus: (status) => set({ buildStatus: status }),
  appendTestOutput: (line) => set((s) => ({ testOutput: [...s.testOutput.slice(-500), line] })),
  appendBuildOutput: (line) => set((s) => ({ buildOutput: [...s.buildOutput.slice(-500), line] })),
  clearTestOutput: () => set({ testOutput: [] }),
  clearBuildOutput: () => set({ buildOutput: [] }),
```

- [ ] **Step 2: Build, commit**

```bash
git add client/src/store.ts
git commit -m "feat: add build/test slice to Zustand store"
```

---

### Task 6: WebSocket — Build/Test Event Handlers

**Files:**
- Modify: `client/src/ws-client.ts`

- [ ] **Step 1: Add event handlers**

```typescript
case "build:status": {
  const statusData = data as any;
  store.setBuildStatus({ test: statusData.test, build: statusData.build });
  break;
}

case "test:output": {
  store.appendTestOutput((data as any).line);
  break;
}

case "test:result": {
  const testData = data as any;
  store.appendTestOutput(testData.passed ? "--- TESTS PASSED ---" : "--- TESTS FAILED ---");
  break;
}

case "build:output": {
  store.appendBuildOutput((data as any).line);
  break;
}

case "build:result": {
  const buildData = data as any;
  store.appendBuildOutput(buildData.passed ? "--- BUILD PASSED ---" : "--- BUILD FAILED ---");
  break;
}
```

- [ ] **Step 2: Build, commit**

```bash
git add client/src/ws-client.ts
git commit -m "feat: add build/test WebSocket event handlers"
```

---

### Task 7: BuildPanel Component

**Files:**
- Create: `client/src/components/BuildPanel.tsx`

- [ ] **Step 1: Create BuildPanel**

```tsx
// client/src/components/BuildPanel.tsx
import { useRef, useEffect, useState } from "react";
import { useOfficeStore } from "../store";
import { SERVER_PORT } from "@oficina/shared";

export function BuildPanel() {
  const buildStatus = useOfficeStore((s) => s.buildStatus);
  const testOutput = useOfficeStore((s) => s.testOutput);
  const buildOutput = useOfficeStore((s) => s.buildOutput);
  const clearTestOutput = useOfficeStore((s) => s.clearTestOutput);
  const clearBuildOutput = useOfficeStore((s) => s.clearBuildOutput);
  const [tab, setTab] = useState<"test" | "build">("test");
  const [testFile, setTestFile] = useState("");
  const outputRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [testOutput, buildOutput]);

  async function runTests() {
    clearTestOutput();
    await fetch(`http://localhost:${SERVER_PORT}/api/run/test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file: testFile || undefined }),
    });
  }

  async function runBuild() {
    clearBuildOutput();
    await fetch(`http://localhost:${SERVER_PORT}/api/run/build`, { method: "POST" });
  }

  async function stopRun() {
    await fetch(`http://localhost:${SERVER_PORT}/api/run/stop`, { method: "POST" });
  }

  const output = tab === "test" ? testOutput : buildOutput;
  const status = tab === "test" ? buildStatus.test : buildStatus.build;

  const statusColor =
    status === "passing" ? "#2e6b4a" :
    status === "failing" ? "#8b3a3a" :
    status === "running" ? "#b8860b" : "#555";

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", gap: 0 }}>
      {/* Tab bar + status */}
      <div style={{ display: "flex", alignItems: "center", borderBottom: "1px solid #3a3a4a", padding: "4px 8px", gap: 8 }}>
        <button onClick={() => setTab("test")} style={{ background: tab === "test" ? "#2a2a3a" : "transparent", color: tab === "test" ? "#e0d0c0" : "#8b7355", border: "1px solid #3a3a4a", borderRadius: 4, padding: "4px 12px", cursor: "pointer", fontSize: 12 }}>
          Tests
        </button>
        <button onClick={() => setTab("build")} style={{ background: tab === "build" ? "#2a2a3a" : "transparent", color: tab === "build" ? "#e0d0c0" : "#8b7355", border: "1px solid #3a3a4a", borderRadius: 4, padding: "4px 12px", cursor: "pointer", fontSize: 12 }}>
          Build
        </button>
        <div style={{ flex: 1 }} />
        <span style={{ color: statusColor, fontSize: 11, fontWeight: 600 }}>
          {status === "unknown" ? "\u25CB" : status === "running" ? "\u25D4" : status === "passing" ? "\u2713" : "\u2717"} {status}
        </span>
      </div>

      {/* Controls */}
      <div style={{ display: "flex", padding: "6px 8px", gap: 6, borderBottom: "1px solid #3a3a4a" }}>
        {tab === "test" && (
          <>
            <input
              value={testFile}
              onChange={(e) => setTestFile(e.target.value)}
              placeholder="Archivo (opcional)"
              style={{ flex: 1, background: "#1a1a2a", color: "#e0d0c0", border: "1px solid #3a3a4a", borderRadius: 4, padding: "3px 8px", fontSize: 11 }}
            />
            <button onClick={runTests} style={{ background: "#2e6b4a", color: "#e0d0c0", border: "none", borderRadius: 4, padding: "3px 10px", cursor: "pointer", fontSize: 11 }}>
              Correr Tests
            </button>
          </>
        )}
        {tab === "build" && (
          <button onClick={runBuild} style={{ background: "#2e6b4a", color: "#e0d0c0", border: "none", borderRadius: 4, padding: "3px 10px", cursor: "pointer", fontSize: 11 }}>
            Correr Build
          </button>
        )}
        {status === "running" && (
          <button onClick={stopRun} style={{ background: "#3a2020", color: "#c08080", border: "none", borderRadius: 4, padding: "3px 10px", cursor: "pointer", fontSize: 11 }}>
            Detener
          </button>
        )}
      </div>

      {/* Output */}
      <div
        ref={outputRef}
        style={{
          flex: 1,
          overflow: "auto",
          padding: 8,
          fontFamily: "monospace",
          fontSize: 11,
          lineHeight: 1.4,
          background: "#0e0e1a",
        }}
      >
        {output.length === 0 ? (
          <div style={{ color: "#555", textAlign: "center", marginTop: 20 }}>
            Sin output. Corre tests o build para ver resultados aquí.
          </div>
        ) : (
          output.map((line, i) => (
            <div key={i} style={{ color: line.includes("FAIL") || line.includes("Error") ? "#c08080" : line.includes("PASS") || line.includes("---") ? "#6b8a6b" : "#c0b090" }}>
              {line}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Build, commit**

```bash
git add client/src/components/BuildPanel.tsx
git commit -m "feat: add BuildPanel component for real-time test/build output"
```

---

### Task 8: BranchManager Component

**Files:**
- Create: `client/src/components/BranchManager.tsx`

- [ ] **Step 1: Create BranchManager**

```tsx
// client/src/components/BranchManager.tsx
import { useState, useEffect } from "react";
import { SERVER_PORT } from "@oficina/shared";

export function BranchManager() {
  const [branches, setBranches] = useState<string[]>([]);
  const [current, setCurrent] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [stashes, setStashes] = useState<string[]>([]);

  useEffect(() => { refresh(); }, []);

  async function refresh() {
    const res = await fetch(`http://localhost:${SERVER_PORT}/api/git/branches`);
    const data = await res.json();
    setBranches(data.branches || []);
    setCurrent(data.current || "");

    const stashRes = await fetch(`http://localhost:${SERVER_PORT}/api/git/stash`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "list" }),
    });
    const stashData = await stashRes.json();
    setStashes(stashData.stashes || []);
  }

  async function switchBranch(name: string) {
    await fetch(`http://localhost:${SERVER_PORT}/api/git/branch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, action: "switch" }),
    });
    refresh();
  }

  async function createBranch() {
    if (!newBranch) return;
    await fetch(`http://localhost:${SERVER_PORT}/api/git/branch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newBranch, action: "create" }),
    });
    setNewBranch("");
    refresh();
  }

  async function mergeBranch(branch: string) {
    await fetch(`http://localhost:${SERVER_PORT}/api/git/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branch }),
    });
    refresh();
  }

  async function stashAction(action: "push" | "pop") {
    await fetch(`http://localhost:${SERVER_PORT}/api/git/stash`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    refresh();
  }

  return (
    <div style={{ padding: 12 }}>
      {/* Current branch */}
      <div style={{ color: "#c67b5c", fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
        Branch actual: <span style={{ color: "#e0d0c0" }}>{current}</span>
      </div>

      {/* Create new */}
      <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
        <input
          value={newBranch}
          onChange={(e) => setNewBranch(e.target.value)}
          placeholder="Nuevo branch..."
          style={{ flex: 1, background: "#1a1a2a", color: "#e0d0c0", border: "1px solid #3a3a4a", borderRadius: 4, padding: "3px 8px", fontSize: 11 }}
          onKeyDown={(e) => e.key === "Enter" && createBranch()}
        />
        <button onClick={createBranch} style={{ background: "#2e6b4a", color: "#e0d0c0", border: "none", borderRadius: 4, padding: "3px 10px", cursor: "pointer", fontSize: 11 }}>
          Crear
        </button>
      </div>

      {/* Branch list */}
      <div style={{ marginBottom: 12 }}>
        {branches.map((b) => (
          <div key={b} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 0", borderBottom: "1px solid #1a1a2a" }}>
            <span style={{ color: b === current ? "#e0d0c0" : "#8b7355", fontSize: 12, fontWeight: b === current ? 600 : 400 }}>
              {b === current ? "\u25B6 " : "  "}{b}
            </span>
            <div style={{ display: "flex", gap: 4 }}>
              {b !== current && (
                <>
                  <button onClick={() => switchBranch(b)} style={{ background: "#3a3a4a", color: "#e0d0c0", border: "none", borderRadius: 3, padding: "1px 6px", cursor: "pointer", fontSize: 10 }}>
                    Cambiar
                  </button>
                  <button onClick={() => mergeBranch(b)} style={{ background: "#3a3a4a", color: "#e0d0c0", border: "none", borderRadius: 3, padding: "1px 6px", cursor: "pointer", fontSize: 10 }}>
                    Merge
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Stash */}
      <div style={{ color: "#c67b5c", fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Stash</div>
      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button onClick={() => stashAction("push")} style={{ background: "#3a3a4a", color: "#e0d0c0", border: "none", borderRadius: 4, padding: "3px 10px", cursor: "pointer", fontSize: 11 }}>
          Guardar (push)
        </button>
        <button onClick={() => stashAction("pop")} disabled={stashes.length === 0} style={{ background: stashes.length > 0 ? "#3a3a4a" : "#2a2a2a", color: stashes.length > 0 ? "#e0d0c0" : "#555", border: "none", borderRadius: 4, padding: "3px 10px", cursor: "pointer", fontSize: 11 }}>
          Restaurar (pop)
        </button>
      </div>
      {stashes.length > 0 && (
        <div style={{ fontSize: 10, color: "#8b7355" }}>
          {stashes.map((s, i) => <div key={i}>{s}</div>)}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Build, commit**

```bash
git add client/src/components/BranchManager.tsx
git commit -m "feat: add BranchManager component for branch/stash operations"
```

---

### Task 9: CommitHistory Component

**Files:**
- Create: `client/src/components/CommitHistory.tsx`

- [ ] **Step 1: Create CommitHistory**

```tsx
// client/src/components/CommitHistory.tsx
import { useState, useEffect } from "react";
import { SERVER_PORT } from "@oficina/shared";

interface Commit {
  hash: string;
  message: string;
  author: string;
  date: string;
}

export function CommitHistory() {
  const [commits, setCommits] = useState<Commit[]>([]);

  useEffect(() => {
    fetch(`http://localhost:${SERVER_PORT}/api/git/log?limit=30`)
      .then((r) => r.json())
      .then((d) => setCommits(d.commits || []))
      .catch(() => {});
  }, []);

  return (
    <div style={{ padding: 12 }}>
      <div style={{ color: "#c67b5c", fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
        Historial de Commits
      </div>
      {commits.map((c) => (
        <div key={c.hash} style={{ display: "flex", gap: 8, padding: "6px 0", borderBottom: "1px solid #1a1a2a" }}>
          <span style={{ color: "#c67b5c", fontSize: 11, fontFamily: "monospace", flexShrink: 0 }}>{c.hash}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ color: "#e0d0c0", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {c.message}
            </div>
            <div style={{ color: "#555", fontSize: 10 }}>
              {c.author} · {new Date(c.date).toLocaleDateString()}
            </div>
          </div>
        </div>
      ))}
      {commits.length === 0 && (
        <div style={{ color: "#555", fontSize: 12, textAlign: "center", marginTop: 20 }}>
          Sin commits
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Build, commit**

```bash
git add client/src/components/CommitHistory.tsx
git commit -m "feat: add CommitHistory component for scrollable git log"
```

---

### Task 10: Integrate into GitPanel and MainPanel

**Files:**
- Modify: `client/src/components/GitPanel.tsx`
- Modify: `client/src/components/MainPanel.tsx`

- [ ] **Step 1: Update GitPanel to include BranchManager and CommitHistory**

Add imports:
```typescript
import { BranchManager } from "./BranchManager";
import { CommitHistory } from "./CommitHistory";
```

Add sub-tabs within GitPanel for "Estado" (existing), "Branches", "Historial".

- [ ] **Step 2: Add BuildPanel to MainPanel**

Add import and tab:
```typescript
import { BuildPanel } from "./BuildPanel";
```

Add "Build" tab button and content rendering:
```tsx
{activeTab === "build" && <BuildPanel />}
```

- [ ] **Step 3: Add build status indicator to StatusBar if it exists**

Check if StatusBar renders build state. If not, add a small indicator showing test/build status.

- [ ] **Step 4: Build, commit**

Run: `npm run build -w client`

```bash
git add client/src/components/GitPanel.tsx client/src/components/MainPanel.tsx
git commit -m "feat: integrate BranchManager, CommitHistory into GitPanel + BuildPanel tab"
```

---

### Task 11: InlineDiff Component

**Files:**
- Create: `client/src/components/InlineDiff.tsx`

- [ ] **Step 1: Create InlineDiff**

A minimal inline diff component that shows file changes within agent chat messages. Shows before/after with color coding.

```tsx
// client/src/components/InlineDiff.tsx
import { useState } from "react";

interface DiffLine {
  type: "add" | "remove" | "context";
  content: string;
}

interface FileDiff {
  filename: string;
  lines: DiffLine[];
}

function parseDiff(diffText: string): FileDiff[] {
  const files: FileDiff[] = [];
  let currentFile: FileDiff | null = null;

  for (const line of diffText.split("\n")) {
    if (line.startsWith("diff --git") || line.startsWith("--- ") || line.startsWith("+++ ")) {
      if (line.startsWith("+++ b/")) {
        currentFile = { filename: line.slice(6), lines: [] };
        files.push(currentFile);
      }
      continue;
    }
    if (line.startsWith("@@")) continue;

    if (currentFile) {
      if (line.startsWith("+")) {
        currentFile.lines.push({ type: "add", content: line.slice(1) });
      } else if (line.startsWith("-")) {
        currentFile.lines.push({ type: "remove", content: line.slice(1) });
      } else {
        currentFile.lines.push({ type: "context", content: line.slice(1) || line });
      }
    }
  }

  return files;
}

export function InlineDiff({
  diffText,
  onApproveFile,
  onRejectFile,
}: {
  diffText: string;
  onApproveFile?: (filename: string) => void;
  onRejectFile?: (filename: string) => void;
}) {
  const files = parseDiff(diffText);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (files.length === 0) return null;

  return (
    <div style={{ margin: "8px 0" }}>
      {files.map((file) => {
        const isCollapsed = collapsed[file.filename];
        const adds = file.lines.filter((l) => l.type === "add").length;
        const removes = file.lines.filter((l) => l.type === "remove").length;

        return (
          <div key={file.filename} style={{ marginBottom: 8, border: "1px solid #3a3a4a", borderRadius: 4, overflow: "hidden" }}>
            {/* File header */}
            <div
              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 8px", background: "#1a1a2a", cursor: "pointer" }}
              onClick={() => setCollapsed({ ...collapsed, [file.filename]: !isCollapsed })}
            >
              <span style={{ color: "#e0d0c0", fontSize: 11, fontFamily: "monospace" }}>
                {isCollapsed ? "\u25B6" : "\u25BC"} {file.filename}
                <span style={{ color: "#6b8a6b", marginLeft: 8 }}>+{adds}</span>
                <span style={{ color: "#c08080", marginLeft: 4 }}>-{removes}</span>
              </span>
              {onApproveFile && (
                <div style={{ display: "flex", gap: 4 }} onClick={(e) => e.stopPropagation()}>
                  <button onClick={() => onApproveFile(file.filename)} style={{ background: "#2e6b4a", color: "#e0d0c0", border: "none", borderRadius: 3, padding: "1px 6px", cursor: "pointer", fontSize: 10 }}>
                    Aceptar
                  </button>
                  {onRejectFile && (
                    <button onClick={() => onRejectFile(file.filename)} style={{ background: "#3a2020", color: "#c08080", border: "none", borderRadius: 3, padding: "1px 6px", cursor: "pointer", fontSize: 10 }}>
                      Rechazar
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Diff lines */}
            {!isCollapsed && (
              <div style={{ padding: "4px 0", fontFamily: "monospace", fontSize: 11, lineHeight: 1.3, maxHeight: 300, overflow: "auto" }}>
                {file.lines.map((line, i) => (
                  <div
                    key={i}
                    style={{
                      padding: "0 8px",
                      background:
                        line.type === "add" ? "rgba(46,107,74,0.15)" :
                        line.type === "remove" ? "rgba(139,58,58,0.15)" : "transparent",
                      color:
                        line.type === "add" ? "#6b8a6b" :
                        line.type === "remove" ? "#c08080" : "#8b7355",
                    }}
                  >
                    {line.type === "add" ? "+" : line.type === "remove" ? "-" : " "}{line.content}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 2: Build, commit**

```bash
git add client/src/components/InlineDiff.tsx
git commit -m "feat: add InlineDiff component with per-file approve/reject"
```

---

### Task 12: End-to-End Verification

- [ ] **Step 1: Run all tests**

Run: `npm test -w server -- --run`
Expected: All tests pass.

- [ ] **Step 2: Build all**

Run: `npm run build`
Expected: All packages build.

- [ ] **Step 3: Manual verification**

1. Open app → verify "Build" tab exists with Tests/Build sub-tabs
2. Click "Correr Tests" → verify output streams in real time
3. Verify StatusBar shows test status indicator
4. Open Git panel → verify Branches sub-tab shows branches
5. Verify commit history loads
6. Verify stash push/pop works

- [ ] **Step 4: Final commit if needed**
