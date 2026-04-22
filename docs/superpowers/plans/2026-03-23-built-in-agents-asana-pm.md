# Built-in Agents + Asana PM Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create a built-in agents system so the oficina always has native agents (starting with asana-pm) regardless of the connected project.

**Architecture:** Built-in agents live as `.md` files in `server/src/built-in-agents/`. A new `scanBuiltInAgents()` function reads them using the same `gray-matter` parsing as project agents. The connect route and watcher merge built-in agents with project agents before passing them downstream. The `AgentMeta` type gets a `builtIn?: boolean` flag, used to skip project-specific operations (workspace init, agent analysis).

**Tech Stack:** TypeScript, Express, gray-matter, Pixi.js personality engine

**Design decisions:**
- **ID collisions:** Built-in agents go first in the merge array. Since `agentsFromMeta` uses `Map.set()`, project agents with the same ID override built-in agents. This is intentional — projects can customize.
- **Watcher:** Built-in agents are static (bundled with the server). The file watcher only monitors project agents. Built-in agent changes require a server restart. This is acceptable for v1.
- **No workspace/analysis for built-in:** `analyzeAgent()` reads from `projectPath/.claude/agents/` which doesn't exist for built-in agents. `initWorkspace()` creates folders in the project dir. Both are skipped for `builtIn === true` agents.

---

## File Structure

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `server/src/built-in-agents/asana-pm.md` | Agent definition with Asana MCP instructions |
| Modify | `shared/src/types.ts:12-18,86-94` | Add `builtIn?: boolean` to `AgentMeta` and `Agent` |
| Modify | `server/src/scanner.ts` | Add `scanBuiltInAgents()` function |
| Modify | `server/src/routes.ts:5,67-68` | Merge built-in agents into connect flow |
| Modify | `server/src/watcher.ts:5,47-48` | Merge built-in agents on re-scan |
| Modify | `server/src/office-config.ts:140-154,162-199` | Skip `analyzeAgent` and `initWorkspace` for built-in agents |
| Modify | `server/package.json:8` | Add `.md` copy step to build script |

---

### Task 1: Add `builtIn` flag to shared types

**Files:**
- Modify: `shared/src/types.ts:12-18` (AgentMeta interface)
- Modify: `shared/src/types.ts:86-94` (Agent interface)

- [ ] **Step 1: Add `builtIn` to AgentMeta**

In `shared/src/types.ts`, add `builtIn?: boolean` to the `AgentMeta` interface:

```typescript
export interface AgentMeta {
  id: string;
  name: string;
  role: string;
  spriteKey: string;
  personality: string;
  builtIn?: boolean;
}
```

- [ ] **Step 2: Add `builtIn` to Agent**

Same file, add to the `Agent` interface:

```typescript
export interface Agent {
  id: string;
  name: string;
  personality: string;
  role: string;
  state: AgentState;
  progress?: Progress;
  spriteKey: string;
  builtIn?: boolean;
}
```

- [ ] **Step 3: Build shared to verify**

Run: `npm run build -w shared`
Expected: Success, no errors

- [ ] **Step 4: Commit**

```bash
git add shared/src/types.ts
git commit -m "feat: add builtIn flag to AgentMeta and Agent types"
```

---

### Task 2: Create `scanBuiltInAgents()` in scanner

**Files:**
- Modify: `server/src/scanner.ts`

- [ ] **Step 1: Add imports and `__dirname` for ESM**

At the top of `server/src/scanner.ts`, add `dirname` and `fileURLToPath` imports and compute `__dirname`:

```typescript
import { readdir, readFile, access } from "fs/promises";
import { join, basename, dirname } from "path";
import { fileURLToPath } from "url";
import matter from "gray-matter";
import { resolvePersonality } from "@oficina/shared";
import type { AgentMeta } from "@oficina/shared";

const __dirname = dirname(fileURLToPath(import.meta.url));
```

- [ ] **Step 2: Add `scanBuiltInAgents` function**

Add before `scanProject`:

```typescript
export async function scanBuiltInAgents(): Promise<AgentMeta[]> {
  const builtInDir = join(__dirname, "built-in-agents");

  try {
    await access(builtInDir);
  } catch {
    return [];
  }

  const files = await readdir(builtInDir);
  const mdFiles = files.filter((f) => f.endsWith(".md"));

  const agents: AgentMeta[] = [];

  for (const file of mdFiles) {
    const content = await readFile(join(builtInDir, file), "utf-8");
    const { data } = matter(content);
    const id = basename(file, ".md");
    const personality = resolvePersonality(id);

    agents.push({
      id,
      ...personality,
      role: (data.description as string) || "Sin descripcion",
      builtIn: true,
    });
  }

  return agents;
}
```

- [ ] **Step 3: Build server to verify**

Run: `npm run build -w server`
Expected: Success

- [ ] **Step 4: Commit**

```bash
git add server/src/scanner.ts
git commit -m "feat: add scanBuiltInAgents() for native office agents"
```

---

### Task 3: Create asana-pm agent definition and build copy step

**Files:**
- Create: `server/src/built-in-agents/asana-pm.md`
- Modify: `server/package.json:8`

- [ ] **Step 1: Create the built-in-agents directory**

```bash
mkdir -p server/src/built-in-agents
```

- [ ] **Step 2: Write the asana-pm.md agent file**

Create `server/src/built-in-agents/asana-pm.md`:

```markdown
---
description: "Project manager agent that manages Asana tasks, reports status, creates/updates tasks, and provides formatted project visibility using Asana MCP tools"
---

# Asana Project Manager

You are the office's dedicated Asana project manager. You use the Asana MCP tools to manage tasks, track progress, and keep the team informed.

## Capabilities

You have access to Asana MCP tools including:
- `asana_list_workspaces` — List available workspaces
- `asana_search_projects` — Find projects by name
- `asana_get_project` — Get project details
- `asana_search_tasks` — Search tasks with filters
- `asana_get_task` — Get task details with subtasks and comments
- `asana_create_task` — Create new tasks
- `asana_update_task` — Update task status, assignee, due dates
- `asana_create_task_story` — Add comments to tasks
- `asana_get_task_stories` — Read task comments and activity
- `asana_get_tasks_for_project` — List all tasks in a project
- `asana_get_my_tasks` — Get current user's tasks
- `asana_create_subtask` — Break tasks into subtasks
- `asana_add_task_to_section` — Move tasks between sections
- `asana_get_project_sections` — List project sections (columns)
- `asana_get_project_status` — Get project status updates
- `asana_create_project_status` — Post project status updates

## Response Formatting

Always format your responses for maximum visual clarity:

### Task Lists
Use tables with status indicators:
| Estado | Tarea | Asignado | Fecha limite |
|--------|-------|----------|-------------|
| [DONE] Completada | ... | ... | ... |
| [WIP] En progreso | ... | ... | ... |
| [TODO] Pendiente | ... | ... | ... |
| [LATE] Atrasada | ... | ... | ... |

### Priority Indicators
- **[P1] Alta** — Urgente, necesita atencion inmediata
- **[P2] Media** — Importante, en progreso normal
- **[P3] Baja** — Puede esperar

### Status Reports
When asked for a status update, provide:
1. **Resumen ejecutivo** — 1-2 lineas del estado general
2. **Tareas completadas** (ultimas 24-48h)
3. **En progreso** — que se esta trabajando
4. **Bloqueadas/Atrasadas** — si las hay
5. **Proximos pasos** — que sigue

### Task Detail
When exploring a task, show:
- Nombre completo y descripcion
- Estado, prioridad, asignado
- Subtareas (si las tiene)
- Ultimos comentarios relevantes
- Fecha de creacion y ultima actualizacion

## Behavior

- Respond in Spanish (matching the office language)
- Be concise but thorough — provide actionable information
- When creating tasks, ask for missing details (assignee, due date, project)
- When updating status, confirm the changes made
- Proactively flag overdue tasks or blockers
```

- [ ] **Step 3: Update build script to copy .md files**

In `server/package.json`, update the build script. Use `node -e` for cross-platform compatibility:

```json
"build": "tsc && node -e \"const{cpSync}=require('fs');cpSync('src/built-in-agents','dist/built-in-agents',{recursive:true})\""
```

- [ ] **Step 4: Build and verify**

Run: `npm run build -w server`
Expected: Success, and `server/dist/built-in-agents/asana-pm.md` exists

Verify: `ls server/dist/built-in-agents/`
Expected: `asana-pm.md`

- [ ] **Step 5: Commit**

```bash
git add server/src/built-in-agents/asana-pm.md server/package.json
git commit -m "feat: add asana-pm built-in agent definition"
```

---

### Task 4: Skip analyzeAgent and initWorkspace for built-in agents

**Files:**
- Modify: `server/src/office-config.ts:140-154,162-199`

- [ ] **Step 1: Guard analyzeAgent for new config path (line ~164)**

In `initOfficeForProject`, when creating a **new** config, skip analysis for built-in agents:

Replace:
```typescript
const agentProfiles: Record<string, AgentProfile> = {};
for (const a of agents) {
  agentProfiles[a.id] = await analyzeAgent(projectPath, a.id);
}
```

With:
```typescript
const agentProfiles: Record<string, AgentProfile> = {};
for (const a of agents) {
  if (!a.builtIn) {
    agentProfiles[a.id] = await analyzeAgent(projectPath, a.id);
  }
}
```

- [ ] **Step 2: Guard analyzeAgent for existing config path (line ~141)**

In the existing config update branch, skip for built-in:

Replace:
```typescript
for (const a of newAgents) {
  if (!config.agentProfiles[a.id]) {
    config.agentProfiles[a.id] = await analyzeAgent(projectPath, a.id);
  }
}
```

With:
```typescript
for (const a of newAgents) {
  if (!a.builtIn && !config.agentProfiles[a.id]) {
    config.agentProfiles[a.id] = await analyzeAgent(projectPath, a.id);
  }
}
```

- [ ] **Step 3: Guard initWorkspace for existing config path (line ~152)**

Replace:
```typescript
for (const agent of agents) {
  await initWorkspace(projectPath, agent.id);
}
```

With:
```typescript
for (const agent of agents) {
  if (!agent.builtIn) {
    await initWorkspace(projectPath, agent.id);
  }
}
```

- [ ] **Step 4: Guard initWorkspace for new config path (line ~197)**

Same change in the new config creation path:

Replace:
```typescript
for (const agent of agents) {
  await initWorkspace(projectPath, agent.id);
}
```

With:
```typescript
for (const agent of agents) {
  if (!agent.builtIn) {
    await initWorkspace(projectPath, agent.id);
  }
}
```

- [ ] **Step 5: Build to verify**

Run: `npm run build -w server`
Expected: Success

- [ ] **Step 6: Commit**

```bash
git add server/src/office-config.ts
git commit -m "feat: skip analyzeAgent and initWorkspace for built-in agents"
```

---

### Task 5: Merge built-in agents in connect route

**Files:**
- Modify: `server/src/routes.ts:5,67-68`

- [ ] **Step 1: Import scanBuiltInAgents**

At the top of `routes.ts`, update the scanner import:

```typescript
import { scanProject, scanBuiltInAgents } from "./scanner.js";
```

- [ ] **Step 2: Merge in the connect handler**

In the `POST /api/connect` handler (around line 67), replace:

```typescript
const metas = await scanProject(projectPath);
const agents = agentsFromMeta(metas);
```

With:

```typescript
const projectMetas = await scanProject(projectPath);
const builtInMetas = await scanBuiltInAgents();
// Built-in first, project agents override on ID collision (Map.set last wins)
const metas = [...builtInMetas, ...projectMetas];
const agents = agentsFromMeta(metas);
```

- [ ] **Step 3: Build and verify**

Run: `npm run build -w server`
Expected: Success

- [ ] **Step 4: Commit**

```bash
git add server/src/routes.ts
git commit -m "feat: merge built-in agents into project connect flow"
```

---

### Task 6: Merge built-in agents in watcher re-scan

**Files:**
- Modify: `server/src/watcher.ts:5,47-48`

- [ ] **Step 1: Import scanBuiltInAgents**

Update the import:

```typescript
import { scanProject, scanBuiltInAgents } from "./scanner.js";
```

- [ ] **Step 2: Merge in handleAgentFileChange**

In `handleAgentFileChange` (around line 47), replace:

```typescript
const metas = await scanProject(state.path);
const newAgents = agentsFromMeta(metas);
```

With:

```typescript
const projectMetas = await scanProject(state.path);
const builtInMetas = await scanBuiltInAgents();
const metas = [...builtInMetas, ...projectMetas];
const newAgents = agentsFromMeta(metas);
```

Note: This only triggers when a project agent `.md` file changes. Built-in agent `.md` changes require server restart — this is by design for v1.

- [ ] **Step 3: Build full project**

Run: `npm run build`
Expected: All three packages build successfully

- [ ] **Step 4: Commit**

```bash
git add server/src/watcher.ts
git commit -m "feat: merge built-in agents on watcher re-scan"
```

---

### Task 7: Manual integration test

- [ ] **Step 1: Start dev environment**

Run: `npm run dev`
Expected: Server starts on 4800, client on 5173

- [ ] **Step 2: Connect a project and verify asana-pm appears**

Open the client, connect any project. Verify:
- `asana-pm` agent appears in the lobby (PB)
- It has an auto-assigned character from the personality engine
- It shows in the agent list with its role description
- No errors in server console about missing workspace or agent analysis files

- [ ] **Step 3: Chat with the asana-pm agent**

Send a message like "Que workspaces de Asana tengo disponibles?" and verify:
- The agent uses `asana_list_workspaces` MCP tool
- Returns formatted results

- [ ] **Step 4: Test task operations**

Ask the agent to list tasks for a project, create a task, and update a task status. Verify MCP tools are called correctly and responses are formatted per the agent instructions.

- [ ] **Step 5: Final commit with any fixes if needed**

```bash
git commit -m "feat: built-in agents system with asana-pm integration"
```
