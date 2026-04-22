# Plan 4: Multi-Project Management — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor server state from singleton to project-keyed map, scope WebSocket connections per project, and add a ProjectDashboard UI showing all connected projects with status.

**Architecture:** Replace the singleton `ProjectState` in `state.ts` with a `Map<string, ProjectState>`. WebSocket connections use `?project=` query param for scoping. Client gets a ProjectDashboard as the initial view with project cards showing agent activity, build status, and cost.

**Tech Stack:** TypeScript, Express, ws (WebSocket), Zustand, React.

**Spec:** `docs/superpowers/specs/2026-03-19-oficina-completa-design.md` — Sections 4.6, 5.4

**Depends on:** Plan 1 (engine module exists), Plan 3 (build status available)

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `server/src/engine/project-registry.ts` | Registry of known projects with summary state |
| `server/tests/engine/project-registry.test.ts` | Tests for project registry |
| `client/src/components/ProjectDashboard.tsx` | Multi-project overview with cards and status |

### Modified Files

| File | Changes |
|------|---------|
| `server/src/state.ts` | Refactor from singleton to project-keyed Map |
| `server/src/ws.ts` | Scope broadcast to project via query param |
| `server/src/routes.ts` | Add project routes, update connect/disconnect, adapt all routes to project-scoped state |
| `server/src/watcher.ts` | Associate watchers with specific projects |
| `server/src/agent-process.ts` | Ensure sessions are project-scoped |
| `shared/src/types.ts` | Add project-related WSEvent variants |
| `client/src/store.ts` | Add projects slice |
| `client/src/ws-client.ts` | Pass project query param, handle project events |
| `client/src/components/MainPanel.tsx` | Show ProjectDashboard when no project selected |
| `client/src/components/Toolbar.tsx` | Add project switcher |

---

### Task 1: Refactor state.ts — Singleton to Map

**Files:**
- Modify: `server/src/state.ts`
- Create: `server/tests/state.test.ts`

- [ ] **Step 1: Write tests for new multi-project state**

```typescript
// server/tests/state.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import {
  getProject,
  setProject,
  removeProject,
  getAllProjects,
  updateProjectAgentState,
} from "../src/state.js";

describe("multi-project state", () => {
  beforeEach(() => {
    // Clear all projects
    for (const p of getAllProjects()) {
      removeProject(p.path);
    }
  });

  it("setProject and getProject round-trip", () => {
    setProject({
      path: "/tmp/project-a",
      name: "Project A",
      agents: new Map(),
      watcher: null,
    });
    const state = getProject("/tmp/project-a");
    expect(state).not.toBeNull();
    expect(state!.name).toBe("Project A");
  });

  it("getAllProjects returns all connected projects", () => {
    setProject({ path: "/a", name: "A", agents: new Map(), watcher: null });
    setProject({ path: "/b", name: "B", agents: new Map(), watcher: null });
    expect(getAllProjects()).toHaveLength(2);
  });

  it("removeProject removes a specific project", () => {
    setProject({ path: "/a", name: "A", agents: new Map(), watcher: null });
    setProject({ path: "/b", name: "B", agents: new Map(), watcher: null });
    removeProject("/a");
    expect(getAllProjects()).toHaveLength(1);
    expect(getProject("/a")).toBeNull();
  });

  it("updateProjectAgentState updates agent in specific project", () => {
    const agents = new Map();
    agents.set("agent-1", { id: "agent-1", name: "A", state: "idle", personality: "", role: "", spriteKey: "" });
    setProject({ path: "/a", name: "A", agents, watcher: null });

    const result = updateProjectAgentState("/a", "agent-1", "working");
    expect(result).toBe(true);
    expect(getProject("/a")!.agents.get("agent-1")!.state).toBe("working");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/state.test.ts`
Expected: FAIL — function signatures don't match

- [ ] **Step 3: Refactor state.ts**

```typescript
// server/src/state.ts
import type { Agent, AgentMeta, AgentState, Progress } from "@oficina/shared";
import type { FSWatcher } from "chokidar";

export interface ProjectState {
  path: string;
  name: string;
  agents: Map<string, Agent>;
  watcher: FSWatcher | null;
}

// Multi-project state map
const projects = new Map<string, ProjectState>();

// ─── Backward-compatible: default project (used when routes don't specify) ───
let defaultProjectPath: string | null = null;

export function getState(): ProjectState | null {
  if (defaultProjectPath) return projects.get(defaultProjectPath) || null;
  // Fallback: return first project
  const first = projects.values().next();
  return first.done ? null : first.value;
}

export function setState(state: ProjectState): void {
  projects.set(state.path, state);
  defaultProjectPath = state.path;
}

export function clearState(): void {
  if (defaultProjectPath) {
    const state = projects.get(defaultProjectPath);
    if (state?.watcher) state.watcher.close();
    projects.delete(defaultProjectPath);
  }
  defaultProjectPath = null;
}

// ─── Multi-project API ───────────────────────────────────

export function getProject(projectPath: string): ProjectState | null {
  return projects.get(projectPath) || null;
}

export function setProject(state: ProjectState): void {
  projects.set(state.path, state);
  if (!defaultProjectPath) defaultProjectPath = state.path;
}

export function removeProject(projectPath: string): void {
  const state = projects.get(projectPath);
  if (state?.watcher) state.watcher.close();
  projects.delete(projectPath);
  if (defaultProjectPath === projectPath) {
    const first = projects.keys().next();
    defaultProjectPath = first.done ? null : first.value;
  }
}

export function getAllProjects(): ProjectState[] {
  return Array.from(projects.values());
}

export function updateProjectAgentState(
  projectPath: string,
  agentId: string,
  state: AgentState,
): boolean {
  const project = projects.get(projectPath);
  if (!project) return false;
  const agent = project.agents.get(agentId);
  if (!agent) return false;
  agent.state = state;
  return true;
}

export function updateProjectAgentProgress(
  projectPath: string,
  agentId: string,
  progress: Progress,
): boolean {
  const project = projects.get(projectPath);
  if (!project) return false;
  const agent = project.agents.get(agentId);
  if (!agent) return false;
  agent.progress = progress;
  return true;
}

// ─── Legacy helpers (keep existing API working) ──────────

export function updateAgentState(agentId: string, state: AgentState): boolean {
  const project = getState();
  if (!project) return false;
  return updateProjectAgentState(project.path, agentId, state);
}

export function updateAgentProgress(agentId: string, progress: Progress): boolean {
  const project = getState();
  if (!project) return false;
  return updateProjectAgentProgress(project.path, agentId, progress);
}

export function agentsFromMeta(metas: AgentMeta[]): Map<string, Agent> {
  const agents = new Map<string, Agent>();
  for (const m of metas) {
    agents.set(m.id, {
      id: m.id,
      name: m.name,
      personality: m.personality,
      role: m.role,
      state: "idle",
      spriteKey: m.spriteKey,
    });
  }
  return agents;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run server/tests/state.test.ts`
Expected: All 4 tests PASS.

- [ ] **Step 5: Verify existing tests still pass**

Run: `npm test -w server -- --run`
Expected: All tests pass (existing code uses `getState()`/`setState()` which are backward-compatible).

- [ ] **Step 6: Commit**

```bash
git add server/src/state.ts server/tests/state.test.ts
git commit -m "refactor: state.ts from singleton to multi-project Map with backward compat"
```

---

### Task 2: Scope WebSocket Connections Per Project

**Files:**
- Modify: `server/src/ws.ts`

- [ ] **Step 1: Read current ws.ts**

Read the file to understand the current broadcast implementation.

- [ ] **Step 2: Add project-scoped broadcasting**

Update `ws.ts` to:
- Store `projectPath` per WebSocket connection (from query param)
- Add `broadcastTo(projectPath, event)` function
- Keep existing `broadcast()` as broadcast-to-all (for project dashboard)

```typescript
// Add to ws.ts
import { parse } from "url";

const clientProjects = new Map<WebSocket, string | null>();

// On connection, extract project from query
wss.on("connection", (ws, req) => {
  const query = parse(req.url || "", true).query;
  const projectPath = (query.project as string) || null;
  clientProjects.set(ws, projectPath);

  ws.on("close", () => {
    clientProjects.delete(ws);
  });
});

export function broadcastTo(projectPath: string, event: WSEvent): void {
  const data = JSON.stringify(event);
  for (const [client, path] of clientProjects) {
    if ((path === projectPath || path === null) && client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}
```

- [ ] **Step 3: Build, commit**

```bash
git add server/src/ws.ts
git commit -m "feat: scope WebSocket connections per project via query param"
```

---

### Task 3: Project Registry

**Files:**
- Create: `server/src/engine/project-registry.ts`
- Create: `server/tests/engine/project-registry.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// server/tests/engine/project-registry.test.ts
import { describe, it, expect } from "vitest";
import { getProjectSummary } from "../../src/engine/project-registry.js";

describe("project-registry", () => {
  it("getProjectSummary returns summary for a connected project", async () => {
    // This test needs a real project state — test with mock
    const summary = await getProjectSummary("/nonexistent");
    expect(summary).toBeNull();
  });
});
```

- [ ] **Step 2: Implement project-registry**

```typescript
// server/src/engine/project-registry.ts
import { getProject, getAllProjects, type ProjectState } from "../state.js";
import { readOfficeStatus } from "../office-config.js";

export interface ProjectSummary {
  path: string;
  name: string;
  agentCount: number;
  activeAgents: number;
  workingAgents: string[];
  lastActivity?: string;
  todayCost: number;
  todayRuns: number;
}

export async function getProjectSummary(projectPath: string): Promise<ProjectSummary | null> {
  const project = getProject(projectPath);
  if (!project) return null;

  const agents = Array.from(project.agents.values());
  const working = agents.filter((a) => a.state === "working");

  let todayCost = 0;
  let todayRuns = 0;
  let lastActivity: string | undefined;

  try {
    const status = await readOfficeStatus(projectPath);
    if (status) {
      for (const agent of Object.values(status.agents)) {
        todayCost += agent.todayRuns.reduce((s, r) => s + (r.cost || 0), 0);
        todayRuns += agent.todayRuns.length;
        if (!lastActivity || agent.lastActivity > lastActivity) {
          lastActivity = agent.lastActivity;
        }
      }
    }
  } catch {
    // status file may not exist
  }

  return {
    path: project.path,
    name: project.name,
    agentCount: agents.length,
    activeAgents: working.length,
    workingAgents: working.map((a) => a.name),
    lastActivity,
    todayCost,
    todayRuns,
  };
}

export async function getAllProjectSummaries(): Promise<ProjectSummary[]> {
  const projects = getAllProjects();
  const summaries: ProjectSummary[] = [];

  for (const project of projects) {
    const summary = await getProjectSummary(project.path);
    if (summary) summaries.push(summary);
  }

  return summaries;
}
```

- [ ] **Step 3: Export, test, commit**

Add to `server/src/engine/index.ts`:
```typescript
export { getProjectSummary, getAllProjectSummaries, type ProjectSummary } from "./project-registry.js";
```

Run: `npm test -w server -- --run server/tests/engine/project-registry.test.ts`

```bash
git add server/src/engine/project-registry.ts server/tests/engine/project-registry.test.ts server/src/engine/index.ts
git commit -m "feat: implement project-registry for multi-project summaries"
```

---

### Task 4: Project API Routes

**Files:**
- Modify: `server/src/routes.ts`

- [ ] **Step 1: Add project routes**

```typescript
import { getAllProjectSummaries, getProjectSummary } from "./engine/index.js";
import { setProject, removeProject, getAllProjects } from "./state.js";

// ─── Multi-Project Routes ────────────────────────────────

app.get("/api/projects", async (_req, res) => {
  const summaries = await getAllProjectSummaries();
  return res.json({ projects: summaries });
});

app.get("/api/projects/summary", async (req, res) => {
  const projectPath = req.query.path as string;
  if (!projectPath) return res.status(400).json({ error: "path query param required" });
  const summary = await getProjectSummary(projectPath);
  if (!summary) return res.status(404).json({ error: "Project not found" });
  return res.json(summary);
});

app.post("/api/disconnect", async (req, res) => {
  const { projectPath } = req.body;
  const state = getState();
  const path = projectPath || state?.path;
  if (!path) return res.status(400).json({ error: "No project to disconnect" });
  removeProject(path);
  return res.json({ ok: true });
});
```

- [ ] **Step 2: Update POST /api/connect to not clear other projects**

In the existing `POST /api/connect` handler, change `clearState()` to only set the new project:
- Replace `clearState()` + `setState()` with `setProject()`
- Keep the existing project connection logic

- [ ] **Step 3: Build, commit**

```bash
git add server/src/routes.ts
git commit -m "feat: add multi-project API routes and update connect/disconnect"
```

---

### Task 5: Client Store — Projects Slice

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add projects state**

Add to `OfficeStore` interface:
```typescript
  // Multi-project
  connectedProjects: Array<{
    path: string;
    name: string;
    agentCount: number;
    activeAgents: number;
    workingAgents: string[];
    todayCost: number;
    todayRuns: number;
  }>;
  setConnectedProjects: (projects: any[]) => void;
```

Add to store:
```typescript
  connectedProjects: [],
  setConnectedProjects: (projects) => set({ connectedProjects: projects }),
```

- [ ] **Step 2: Build, commit**

```bash
git add client/src/store.ts
git commit -m "feat: add multi-project slice to Zustand store"
```

---

### Task 6: WebSocket — Project Query Param

**Files:**
- Modify: `client/src/ws-client.ts`

- [ ] **Step 1: Pass project path as query param**

Update `connectWS()` to accept optional project path:

```typescript
export function connectWS(projectPath?: string): void {
  const params = projectPath ? `?project=${encodeURIComponent(projectPath)}` : "";
  ws = new WebSocket(`ws://localhost:${SERVER_PORT}/ws${params}`);
  // ... rest stays the same
}
```

- [ ] **Step 2: Build, commit**

```bash
git add client/src/ws-client.ts
git commit -m "feat: pass project path as WebSocket query param for scoping"
```

---

### Task 7: ProjectDashboard Component

**Files:**
- Create: `client/src/components/ProjectDashboard.tsx`

- [ ] **Step 1: Create ProjectDashboard**

```tsx
// client/src/components/ProjectDashboard.tsx
import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import { SERVER_PORT } from "@oficina/shared";

interface ProjectCard {
  path: string;
  name: string;
  agentCount: number;
  activeAgents: number;
  workingAgents: string[];
  todayCost: number;
  todayRuns: number;
}

export function ProjectDashboard({ onSelectProject }: { onSelectProject: (path: string) => void }) {
  const [projects, setProjects] = useState<ProjectCard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchProjects();
    const interval = setInterval(fetchProjects, 5000);
    return () => clearInterval(interval);
  }, []);

  async function fetchProjects() {
    try {
      const res = await fetch(`http://localhost:${SERVER_PORT}/api/projects`);
      const data = await res.json();
      setProjects(data.projects || []);
    } catch {
      // server not available
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", color: "#8b7355" }}>
        Cargando proyectos...
      </div>
    );
  }

  return (
    <div style={{ padding: 20, maxWidth: 800, margin: "0 auto" }}>
      <h2 style={{ color: "#c67b5c", fontSize: 18, fontWeight: 600, marginBottom: 16, fontFamily: "monospace" }}>
        Oficina — Proyectos
      </h2>

      {projects.length === 0 && (
        <div style={{ color: "#555", fontSize: 13, textAlign: "center", marginTop: 40 }}>
          No hay proyectos conectados.<br />
          Conecta un proyecto desde la barra superior.
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 12 }}>
        {projects.map((p) => (
          <div
            key={p.path}
            onClick={() => onSelectProject(p.path)}
            style={{
              background: "#1e1e2e",
              border: "1px solid #3a3a4a",
              borderRadius: 8,
              padding: 16,
              cursor: "pointer",
              transition: "border-color 0.2s",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#c67b5c")}
            onMouseLeave={(e) => (e.currentTarget.style.borderColor = "#3a3a4a")}
          >
            {/* Project name */}
            <div style={{ color: "#e0d0c0", fontSize: 15, fontWeight: 600, marginBottom: 8 }}>
              {p.name}
            </div>
            <div style={{ color: "#555", fontSize: 10, marginBottom: 10, fontFamily: "monospace" }}>
              {p.path}
            </div>

            {/* Stats */}
            <div style={{ display: "flex", gap: 16, marginBottom: 8 }}>
              <div>
                <div style={{ color: "#8b7355", fontSize: 10 }}>Agentes</div>
                <div style={{ color: "#e0d0c0", fontSize: 14, fontWeight: 600 }}>{p.agentCount}</div>
              </div>
              <div>
                <div style={{ color: "#8b7355", fontSize: 10 }}>Activos</div>
                <div style={{ color: p.activeAgents > 0 ? "#2e6b4a" : "#555", fontSize: 14, fontWeight: 600 }}>{p.activeAgents}</div>
              </div>
              <div>
                <div style={{ color: "#8b7355", fontSize: 10 }}>Runs hoy</div>
                <div style={{ color: "#e0d0c0", fontSize: 14, fontWeight: 600 }}>{p.todayRuns}</div>
              </div>
              <div>
                <div style={{ color: "#8b7355", fontSize: 10 }}>Costo hoy</div>
                <div style={{ color: "#e0d0c0", fontSize: 14, fontWeight: 600 }}>${p.todayCost.toFixed(2)}</div>
              </div>
            </div>

            {/* Working agents */}
            {p.workingAgents.length > 0 && (
              <div style={{ fontSize: 11, color: "#2e6b4a" }}>
                Trabajando: {p.workingAgents.join(", ")}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Build, commit**

```bash
git add client/src/components/ProjectDashboard.tsx
git commit -m "feat: add ProjectDashboard component for multi-project overview"
```

---

### Task 8: Wire ProjectDashboard into App

**Files:**
- Modify: `client/src/components/MainPanel.tsx` or the top-level app component

- [ ] **Step 1: Show ProjectDashboard when no project selected**

In the main app layout, add logic:
- If `projectPath` is null → show `<ProjectDashboard onSelectProject={...} />`
- If `projectPath` is set → show current office view (existing behavior)

- [ ] **Step 2: Add project switcher to Toolbar**

In `Toolbar.tsx`, add a button or dropdown to switch between connected projects. When clicked, set `projectPath` to the selected project and reconnect WebSocket.

- [ ] **Step 3: Build, commit**

```bash
git add client/src/components/MainPanel.tsx client/src/components/Toolbar.tsx
git commit -m "feat: wire ProjectDashboard as initial view + project switcher in Toolbar"
```

---

### Task 9: End-to-End Verification

- [ ] **Step 1: Run all tests**

Run: `npm test -w server -- --run`
Expected: All tests pass including new state.test.ts.

- [ ] **Step 2: Build all**

Run: `npm run build`
Expected: All packages build.

- [ ] **Step 3: Manual verification**

1. Start app with no project connected → verify ProjectDashboard shows
2. Connect Project A → verify office loads
3. Connect Project B (new tab or via UI) → verify both appear in dashboard
4. Switch between projects → verify agents/state update correctly
5. Disconnect a project → verify it's removed from dashboard

- [ ] **Step 4: Final commit if needed**

```bash
git add -A
git commit -m "fix: resolve issues found during multi-project e2e verification"
```
