# Agent Workspaces — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each agent a persistent workspace with typed artifacts (reports, flows, incidents, etc.) saved progressively during conversations, with formatted views in the UI.

**Architecture:** Workspaces live in `.claude/oficina/workspaces/{agent-type}/` with a `_meta.json` index. PostToolUse hooks analyze tool output and save artifacts via Sonnet. The frontend has type-specific renderers (report, flow, incident) and a live feed in active agent tabs. Workspace instructions are injected into agent system prompts alongside existing memory.

**Tech Stack:** TypeScript, Express 5, Claude Agent SDK (query), React 19, Zustand 5, gray-matter (YAML frontmatter parsing)

---

## File Structure

### New files

| File | Responsibility |
|------|---------------|
| `server/src/workspace-manager.ts` | CRUD for workspace files, _meta.json, categorization, directory creation |
| `server/src/workspace-analyzer.ts` | PostToolUse analysis logic, Sonnet SDK calls, auto-save rules |
| `server/src/workspace-routes.ts` | API endpoints for workspace data |
| `client/src/components/WorkspaceExplorer.tsx` | Full workspace browser with section tabs and file list |
| `client/src/components/WorkspaceViewer.tsx` | Dispatcher that routes to type-specific renderers |
| `client/src/components/ArtifactRenderers.tsx` | ReportView, FlowView, IncidentView, GenericView in one file |
| `client/src/components/WorkspaceLiveFeed.tsx` | Real-time save feed in active agent tab |
| `server/tests/workspace-manager.test.ts` | Tests for workspace CRUD and categorization |

### Modified files

| File | Change |
|------|--------|
| `shared/src/types.ts` | Add workspace WS event types |
| `server/src/office-config.ts` | Create workspace dirs on project init |
| `server/src/agent-process.ts` | Add workspace analysis to PostToolUse hook |
| `server/src/engine/memory-injector.ts` | Add workspace instructions to agent prompt |
| `server/src/routes.ts` | Mount workspace routes |
| `client/src/ws-client.ts` | Handle workspace:* events |
| `client/src/store.ts` | Add workspace live feed state |
| `client/src/components/AgentProfile.tsx` | Add WorkspaceExplorer section |
| `client/src/components/AgentTab.tsx` | Add WorkspaceLiveFeed |

---

### Task 1: Shared types — workspace WS events

**Files:**
- Modify: `shared/src/types.ts`

- [ ] **Step 1: Add workspace event types to WSEvent union**

Add after the `terminal:exit` line (around line 76):

```typescript
| { type: "workspace:saved"; agentId: string; section: string; fileName: string; title: string; artifactType: string }
| { type: "workspace:analyzing"; agentId: string }
```

- [ ] **Step 2: Build shared**

Run: `cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart && npm run build -w shared`

- [ ] **Step 3: Commit**

```bash
git add shared/src/types.ts
git commit -m "feat: add workspace WS event types"
```

---

### Task 2: Workspace manager — CRUD, categorization, directory creation

**Files:**
- Create: `server/src/workspace-manager.ts`
- Create: `server/tests/workspace-manager.test.ts`

- [ ] **Step 1: Write tests**

```typescript
// server/tests/workspace-manager.test.ts
import { describe, it, expect } from "vitest";
import { categorizeAgent, getDefaultSections } from "../src/workspace-manager.js";

describe("workspace-manager", () => {
  it("categorizes debugging agents", () => {
    expect(categorizeAgent("test-debugger")).toBe("Debugging");
    expect(categorizeAgent("sentry-error-analyst")).toBe("Debugging");
  });

  it("categorizes testing agents", () => {
    expect(categorizeAgent("test-generator")).toBe("Testing");
    expect(categorizeAgent("test-runner")).toBe("Testing");
  });

  it("categorizes development agents", () => {
    expect(categorizeAgent("fiado-creation-agent")).toBe("Desarrollo");
    expect(categorizeAgent("fiado-refactoring-agent")).toBe("Desarrollo");
  });

  it("categorizes analysis agents", () => {
    expect(categorizeAgent("flow-analyzer")).toBe("Analisis");
    expect(categorizeAgent("flow-docs")).toBe("Analisis");
  });

  it("returns correct default sections per category", () => {
    const sections = getDefaultSections("Testing");
    expect(sections.map(s => s.id)).toContain("reports");
    expect(sections.map(s => s.id)).toContain("test-plans");
    expect(sections.map(s => s.id)).toContain("coverage");
    expect(sections.map(s => s.id)).toContain("notes");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --testPathPattern=workspace-manager`

- [ ] **Step 3: Implement workspace-manager.ts**

```typescript
// server/src/workspace-manager.ts
import { readdir, readFile, writeFile, mkdir, stat, unlink } from "node:fs/promises";
import { join, basename } from "node:path";
import matter from "gray-matter";

// ─── Types ───────────────────────────────────────────────

export interface WorkspaceSection {
  id: string;
  label: string;
  auto: boolean;
}

export interface WorkspaceMeta {
  agentType: string;
  createdAt: string;
  lastUpdated: string;
  sections: WorkspaceSection[];
}

export interface WorkspaceArtifact {
  fileName: string;
  title: string;
  type: string;
  date: string;
  agent: string;
  session?: string;
  trigger?: string;
  content: string;
}

// ─── Categorization ──────────────────────────────────────

type AgentCategory = "Debugging" | "Testing" | "Desarrollo" | "Analisis" | "General";

export function categorizeAgent(agentId: string): AgentCategory {
  const id = agentId.toLowerCase();
  if (id.includes("debug") || id.includes("sentry") || id.includes("error")) return "Debugging";
  if (id.includes("test") || id.includes("runner") || id.includes("spec") || id.includes("e2e")) return "Testing";
  if (id.includes("creat") || id.includes("refactor") || id.includes("build")) return "Desarrollo";
  if (id.includes("analy") || id.includes("flow") || id.includes("doc")) return "Analisis";
  return "General";
}

const SECTION_MAP: Record<AgentCategory, WorkspaceSection[]> = {
  Analisis: [
    { id: "reports", label: "Reportes", auto: true },
    { id: "flows", label: "Flujos", auto: true },
    { id: "references", label: "Referencias", auto: true },
    { id: "notes", label: "Notas", auto: true },
  ],
  Testing: [
    { id: "reports", label: "Reportes", auto: true },
    { id: "test-plans", label: "Planes de test", auto: true },
    { id: "coverage", label: "Cobertura", auto: true },
    { id: "notes", label: "Notas", auto: true },
  ],
  Debugging: [
    { id: "reports", label: "Reportes", auto: true },
    { id: "incidents", label: "Incidentes", auto: true },
    { id: "root-causes", label: "Causas raiz", auto: true },
    { id: "notes", label: "Notas", auto: true },
  ],
  Desarrollo: [
    { id: "reports", label: "Reportes", auto: true },
    { id: "artifacts", label: "Artefactos", auto: true },
    { id: "patterns", label: "Patrones", auto: true },
    { id: "notes", label: "Notas", auto: true },
  ],
  General: [
    { id: "reports", label: "Reportes", auto: true },
    { id: "artifacts", label: "Artefactos", auto: true },
    { id: "references", label: "Referencias", auto: true },
    { id: "notes", label: "Notas", auto: true },
  ],
};

export function getDefaultSections(category: AgentCategory): WorkspaceSection[] {
  return SECTION_MAP[category] || SECTION_MAP.General;
}

// ─── Workspace paths ─────────────────────────────────────

function workspacePath(projectPath: string, agentType: string): string {
  return join(projectPath, ".claude", "oficina", "workspaces", agentType);
}

function metaPath(projectPath: string, agentType: string): string {
  return join(workspacePath(projectPath, agentType), "_meta.json");
}

// ─── Init workspace ──────────────────────────────────────

export async function initWorkspace(projectPath: string, agentType: string): Promise<void> {
  const wsPath = workspacePath(projectPath, agentType);
  const meta = metaPath(projectPath, agentType);

  // Check if already exists
  try {
    await stat(meta);
    return; // Already initialized
  } catch { /* doesn't exist, create it */ }

  const category = categorizeAgent(agentType);
  const sections = getDefaultSections(category);

  // Create directories
  await mkdir(wsPath, { recursive: true });
  for (const section of sections) {
    await mkdir(join(wsPath, section.id), { recursive: true });
  }

  // Write meta
  const metaData: WorkspaceMeta = {
    agentType,
    createdAt: new Date().toISOString(),
    lastUpdated: new Date().toISOString(),
    sections,
  };
  await writeFile(meta, JSON.stringify(metaData, null, 2));
}

// ─── Read meta ───────────────────────────────────────────

export async function readWorkspaceMeta(projectPath: string, agentType: string): Promise<WorkspaceMeta | null> {
  try {
    const content = await readFile(metaPath(projectPath, agentType), "utf-8");
    return JSON.parse(content);
  } catch {
    return null;
  }
}

// ─── List files in a section ─────────────────────────────

export async function listSectionFiles(
  projectPath: string, agentType: string, section: string
): Promise<Array<{ fileName: string; title: string; type: string; date: string }>> {
  const dir = join(workspacePath(projectPath, agentType), section);
  try {
    const files = await readdir(dir);
    const results = [];
    for (const f of files.filter((f) => f.endsWith(".md"))) {
      try {
        const raw = await readFile(join(dir, f), "utf-8");
        const { data } = matter(raw);
        results.push({
          fileName: f,
          title: (data.title as string) || f.replace(".md", ""),
          type: (data.type as string) || "note",
          date: (data.date as string) || "",
        });
      } catch {
        results.push({ fileName: f, title: f.replace(".md", ""), type: "note", date: "" });
      }
    }
    return results.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  } catch {
    return [];
  }
}

// ─── Read artifact ───────────────────────────────────────

export async function readArtifact(
  projectPath: string, agentType: string, section: string, fileName: string
): Promise<WorkspaceArtifact | null> {
  try {
    const filePath = join(workspacePath(projectPath, agentType), section, fileName);
    const raw = await readFile(filePath, "utf-8");
    const { data, content } = matter(raw);
    return {
      fileName,
      title: (data.title as string) || fileName,
      type: (data.type as string) || "note",
      date: (data.date as string) || "",
      agent: (data.agent as string) || agentType,
      session: data.session as string | undefined,
      trigger: data.trigger as string | undefined,
      content: content.trim(),
    };
  } catch {
    return null;
  }
}

// ─── Save artifact ───────────────────────────────────────

export async function saveArtifact(
  projectPath: string,
  agentType: string,
  section: string,
  title: string,
  type: string,
  content: string,
  extra?: { session?: string; trigger?: string },
): Promise<string> {
  const dir = join(workspacePath(projectPath, agentType), section);
  await mkdir(dir, { recursive: true });

  const date = new Date().toISOString();
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
  const datePrefix = date.slice(0, 10);
  const fileName = `${datePrefix}-${slug}.md`;

  const frontmatter = {
    type,
    date,
    agent: agentType,
    title,
    ...(extra?.session && { session: extra.session }),
    ...(extra?.trigger && { trigger: extra.trigger }),
  };

  const fileContent = matter.stringify(content, frontmatter);
  await writeFile(join(dir, fileName), fileContent);

  // Update meta lastUpdated
  try {
    const meta = await readWorkspaceMeta(projectPath, agentType);
    if (meta) {
      meta.lastUpdated = date;
      // Add section if not in meta
      if (!meta.sections.find((s) => s.id === section)) {
        meta.sections.push({ id: section, label: section, auto: false });
      }
      await writeFile(metaPath(projectPath, agentType), JSON.stringify(meta, null, 2));
    }
  } catch { /* ignore meta update errors */ }

  return fileName;
}

// ─── Create section ──────────────────────────────────────

export async function createSection(
  projectPath: string, agentType: string, sectionId: string, label: string
): Promise<void> {
  const dir = join(workspacePath(projectPath, agentType), sectionId);
  await mkdir(dir, { recursive: true });

  const meta = await readWorkspaceMeta(projectPath, agentType);
  if (meta) {
    if (!meta.sections.find((s) => s.id === sectionId)) {
      meta.sections.push({ id: sectionId, label, auto: false });
      meta.lastUpdated = new Date().toISOString();
      await writeFile(metaPath(projectPath, agentType), JSON.stringify(meta, null, 2));
    }
  }
}

// ─── Delete artifact ─────────────────────────────────────

export async function deleteArtifact(
  projectPath: string, agentType: string, section: string, fileName: string
): Promise<void> {
  const filePath = join(workspacePath(projectPath, agentType), section, fileName);
  await unlink(filePath);
}

// ─── Get workspace stats ─────────────────────────────────

export async function getWorkspaceStats(
  projectPath: string, agentType: string
): Promise<Record<string, number>> {
  const meta = await readWorkspaceMeta(projectPath, agentType);
  if (!meta) return {};
  const stats: Record<string, number> = {};
  for (const section of meta.sections) {
    const files = await listSectionFiles(projectPath, agentType, section.id);
    stats[section.id] = files.length;
  }
  return stats;
}

// ─── Build workspace instructions for agent prompt ───────

export function buildWorkspaceInstructions(agentType: string, sections: WorkspaceSection[]): string {
  const sectionList = sections.map((s) => `- ${s.id}/ — ${s.label}`).join("\n");
  return `
# Tu Espacio de Trabajo

Tienes un espacio de trabajo en .claude/oficina/workspaces/${agentType}/
donde puedes guardar artefactos de tu trabajo para referencia futura.

## Secciones disponibles:
${sectionList}

## Formato de archivos:
Cada archivo DEBE tener frontmatter YAML:
---
type: report | flow | incident | reference | note | pattern | artifact
date: {ISO timestamp}
agent: ${agentType}
title: {titulo descriptivo}
---

## Cuando guardar:
- Terminaste un analisis → guarda en reports/
- Encontraste un flujo → guarda en flows/
- Descubriste un bug → guarda en incidents/
- Material de referencia → guarda en references/
- Observaciones → guarda en notes/

## Puedes crear nuevas secciones:
Si necesitas una carpeta que no existe, creala y agrega la entrada en _meta.json con auto: false.
`.trim();
}
```

- [ ] **Step 4: Run tests**

Run: `npm test -w server -- --testPathPattern=workspace-manager`

- [ ] **Step 5: Commit**

```bash
git add server/src/workspace-manager.ts server/tests/workspace-manager.test.ts
git commit -m "feat: add workspace manager with CRUD, categorization, instructions"
```

---

### Task 3: Workspace analyzer — PostToolUse analysis

**Files:**
- Create: `server/src/workspace-analyzer.ts`

- [ ] **Step 1: Implement analyzer**

```typescript
// server/src/workspace-analyzer.ts
import { query } from "@anthropic-ai/claude-agent-sdk";
import { saveArtifact } from "./workspace-manager.js";
import { broadcast } from "./ws.js";

interface AnalysisResult {
  save: boolean;
  section: string;
  title: string;
  content: string;
  type: string;
}

// Auto-save rules (no AI needed)
function checkAutoSave(
  toolName: string, toolOutput: string
): AnalysisResult | null {
  // Bash: test results
  if (toolName === "Bash" && (toolOutput.includes("Tests:") || toolOutput.includes("test") && toolOutput.includes("pass"))) {
    if (toolOutput.length > 200) {
      return {
        save: true,
        section: "reports",
        title: `Test results ${new Date().toISOString().slice(0, 16)}`,
        content: toolOutput.slice(0, 3000),
        type: "report",
      };
    }
  }

  // Bash: error with stack trace
  if (toolName === "Bash" && (toolOutput.includes("Error:") || toolOutput.includes("at ")) && toolOutput.includes("\n")) {
    if (toolOutput.length > 300) {
      return {
        save: true,
        section: "incidents",
        title: `Error ${new Date().toISOString().slice(0, 16)}`,
        content: toolOutput.slice(0, 3000),
        type: "incident",
      };
    }
  }

  return null;
}

// AI-analyzed save (Sonnet decides)
async function analyzeWithAI(
  agentType: string, toolName: string, toolOutput: string
): Promise<AnalysisResult | null> {
  try {
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), 8000);

    let result = "";
    const q = query({
      prompt: `Given this ${toolName} result from agent "${agentType}", should something be saved to the agent's workspace?

Tool result (truncated):
${toolOutput.slice(0, 500)}

Respond JSON only, no markdown:
{"save": boolean, "section": "reports|flows|incidents|references|notes|artifacts|patterns", "title": "descriptive title in Spanish", "type": "report|flow|incident|reference|note|pattern|artifact", "content": "formatted markdown content to save"}

If nothing worth saving, respond: {"save": false}`,
      options: {
        abortController,
        maxTurns: 1,
        permissionMode: "bypassPermissions",
        allowDangerouslySkipPermissions: true,
        model: "claude-sonnet-4-6",
        disallowedTools: ["Agent", "Read", "Write", "Edit", "Bash", "Grep", "Glob", "WebSearch", "WebFetch"],
        systemPrompt: "You analyze tool outputs and decide if they should be saved as workspace artifacts. Respond ONLY with JSON. Be selective — only save genuinely useful artifacts.",
      },
    });

    for await (const msg of q) {
      if (abortController.signal.aborted) break;
      if (msg.type === "result") {
        const text = (msg as any).result;
        if (typeof text === "string") result = text;
      }
      if (msg.type === "assistant" && typeof msg.message === "object" && "content" in msg.message) {
        for (const block of (msg.message as any).content) {
          if (block.type === "text") result += block.text;
        }
      }
    }

    clearTimeout(timeout);

    // Parse JSON from result
    const jsonMatch = result.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as AnalysisResult;
    return parsed.save ? parsed : null;
  } catch {
    return null;
  }
}

// Main entry point — called from PostToolUse hook
export async function analyzeToolOutput(
  projectPath: string,
  agentId: string,
  agentType: string,
  toolName: string,
  toolOutput: string,
  sessionId?: string,
): Promise<void> {
  if (toolOutput.length < 200) return; // Skip trivial outputs

  // Try auto-save first
  const autoResult = checkAutoSave(toolName, toolOutput);
  if (autoResult) {
    const fileName = await saveArtifact(
      projectPath, agentType, autoResult.section,
      autoResult.title, autoResult.type, autoResult.content,
      { session: sessionId, trigger: `PostToolUse:${toolName}` },
    );
    broadcast({
      type: "workspace:saved",
      agentId,
      section: autoResult.section,
      fileName,
      title: autoResult.title,
      artifactType: autoResult.type,
    });
    return;
  }

  // For non-trivial outputs, ask AI
  broadcast({ type: "workspace:analyzing", agentId });

  const aiResult = await analyzeWithAI(agentType, toolName, toolOutput);
  if (aiResult) {
    const fileName = await saveArtifact(
      projectPath, agentType, aiResult.section,
      aiResult.title, aiResult.type, aiResult.content,
      { session: sessionId, trigger: `PostToolUse:${toolName}:AI` },
    );
    broadcast({
      type: "workspace:saved",
      agentId,
      section: aiResult.section,
      fileName,
      title: aiResult.title,
      artifactType: aiResult.type,
    });
  }
}
```

- [ ] **Step 2: Build**

Run: `npm run build -w server`

- [ ] **Step 3: Commit**

```bash
git add server/src/workspace-analyzer.ts
git commit -m "feat: add workspace analyzer with auto-save rules and AI analysis"
```

---

### Task 4: Workspace routes — API endpoints

**Files:**
- Create: `server/src/workspace-routes.ts`
- Modify: `server/src/routes.ts`

- [ ] **Step 1: Implement routes**

```typescript
// server/src/workspace-routes.ts
import { Router } from "express";
import { getState } from "./state.js";
import {
  readWorkspaceMeta, listSectionFiles, readArtifact,
  saveArtifact, createSection, deleteArtifact, getWorkspaceStats,
} from "./workspace-manager.js";

export function createWorkspaceRoutes(): Router {
  const router = Router();

  router.get("/api/workspace/:agentType", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }
    const meta = await readWorkspaceMeta(state.path, req.params.agentType);
    if (!meta) { res.status(404).json({ error: "workspace not found" }); return; }
    res.json(meta);
  });

  router.get("/api/workspace/:agentType/_stats", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }
    const stats = await getWorkspaceStats(state.path, req.params.agentType);
    res.json(stats);
  });

  router.get("/api/workspace/:agentType/:section", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }
    const files = await listSectionFiles(state.path, req.params.agentType, req.params.section);
    res.json({ files });
  });

  router.get("/api/workspace/:agentType/:section/:fileName", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }
    const artifact = await readArtifact(state.path, req.params.agentType, req.params.section, req.params.fileName);
    if (!artifact) { res.status(404).json({ error: "artifact not found" }); return; }
    res.json(artifact);
  });

  router.post("/api/workspace/:agentType/:section", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }
    const { title, type, content } = req.body;
    if (!title || !content) { res.status(400).json({ error: "title and content required" }); return; }
    const fileName = await saveArtifact(state.path, req.params.agentType, req.params.section, title, type || "note", content);
    res.json({ ok: true, fileName });
  });

  router.post("/api/workspace/:agentType/_sections", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }
    const { id, label } = req.body;
    if (!id || !label) { res.status(400).json({ error: "id and label required" }); return; }
    await createSection(state.path, req.params.agentType, id, label);
    res.json({ ok: true });
  });

  router.delete("/api/workspace/:agentType/:section/:fileName", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }
    await deleteArtifact(state.path, req.params.agentType, req.params.section, req.params.fileName);
    res.json({ ok: true });
  });

  return router;
}
```

- [ ] **Step 2: Mount in routes.ts**

Import and mount: `router.use(createWorkspaceRoutes());`

- [ ] **Step 3: Build**

Run: `npm run build -w server`

- [ ] **Step 4: Commit**

```bash
git add server/src/workspace-routes.ts server/src/routes.ts
git commit -m "feat: add workspace API routes"
```

---

### Task 5: Integrate PostToolUse hook + workspace init

**Files:**
- Modify: `server/src/agent-process.ts`
- Modify: `server/src/office-config.ts`

- [ ] **Step 1: Add workspace analysis to PostToolUse hook**

In `agent-process.ts`, import analyzer and workspace init:

```typescript
import { analyzeToolOutput } from "./workspace-analyzer.js";
import { initWorkspace } from "./workspace-manager.js";
```

In the PostToolUse hook (around line 214), after the existing broadcast, add the workspace analysis call (async, non-blocking):

```typescript
PostToolUse: [{
  hooks: [async (input: any) => {
    broadcastAgent(agentId, {
      type: "agent-tab:hook_post_tool",
      agentId,
      toolName: input.tool_name,
      output: (input.tool_output || "").slice(0, 300),
    });
    // Workspace analysis — fire and forget, don't block
    if (input.tool_output && session.projectPath) {
      analyzeToolOutput(
        session.projectPath, agentId, session.agentType,
        input.tool_name, input.tool_output,
        session.sessionId,
      ).catch(() => {}); // Silent fail
    }
    return {};
  }],
}],
```

- [ ] **Step 2: Init workspaces on project connect**

In `office-config.ts`, in `initOfficeForProject()`, after agents are analyzed, init workspace for each:

```typescript
import { initWorkspace } from "./workspace-manager.js";

// Inside initOfficeForProject(), after agent profiles are built:
for (const agent of agents) {
  await initWorkspace(projectPath, agent.id);
}
```

- [ ] **Step 3: Build**

Run: `npm run build -w server`

- [ ] **Step 4: Commit**

```bash
git add server/src/agent-process.ts server/src/office-config.ts
git commit -m "feat: integrate workspace analysis in PostToolUse + init on connect"
```

---

### Task 6: Memory injector — add workspace instructions

**Files:**
- Modify: `server/src/engine/memory-injector.ts`

- [ ] **Step 1: Add workspace instructions to buildMemoryBlock**

Import and call:

```typescript
import { readWorkspaceMeta, buildWorkspaceInstructions } from "../workspace-manager.js";
```

Update `buildMemoryBlock` signature to accept workspace sections:

```typescript
export function buildMemoryBlock(
  globalFiles: MemoryFile[],
  agentMemory: MemoryFile | null,
  workspaceSections?: Array<{ id: string; label: string }>,
): string {
```

Add workspace section with priority 0 (highest) at the beginning of the sections array:

```typescript
if (workspaceSections && workspaceSections.length > 0) {
  const agentType = agentMemory ? basename(agentMemory.filename, ".md") : "unknown";
  sections.push({
    header: "## Workspace Instructions",
    content: buildWorkspaceInstructions(agentType, workspaceSections as any),
    priority: 0,
  });
}
```

- [ ] **Step 2: Update callers to pass workspace sections**

In `agent-process.ts` where `buildMemoryBlock()` is called, fetch workspace meta and pass sections:

```typescript
const wsMeta = await readWorkspaceMeta(session.projectPath, session.agentType);
const memoryAppend = buildMemoryBlock(memFiles, agentMem, wsMeta?.sections);
```

- [ ] **Step 3: Build**

Run: `npm run build -w server`

- [ ] **Step 4: Commit**

```bash
git add server/src/engine/memory-injector.ts server/src/agent-process.ts
git commit -m "feat: inject workspace instructions into agent system prompts"
```

---

### Task 7: Client store + WS events

**Files:**
- Modify: `client/src/store.ts`
- Modify: `client/src/ws-client.ts`

- [ ] **Step 1: Add workspace state to store**

```typescript
// New state
workspaceFeed: Array<{ agentId: string; section: string; fileName: string; title: string; type: string; timestamp: number }>;
workspaceAnalyzing: string | null; // agentId currently being analyzed

// New actions
appendWorkspaceFeed: (item: { agentId: string; section: string; fileName: string; title: string; type: string }) => void;
setWorkspaceAnalyzing: (agentId: string | null) => void;
```

Implementation:
```typescript
workspaceFeed: [],
workspaceAnalyzing: null,

appendWorkspaceFeed: (item) => set((s) => ({
  workspaceFeed: [...s.workspaceFeed.slice(-50), { ...item, timestamp: Date.now() }],
  workspaceAnalyzing: null,
})),
setWorkspaceAnalyzing: (agentId) => set({ workspaceAnalyzing: agentId }),
```

- [ ] **Step 2: Add WS handlers**

In `ws-client.ts`, add cases:

```typescript
case "workspace:saved": {
  useOfficeStore.getState().appendWorkspaceFeed({
    agentId: data.agentId,
    section: data.section,
    fileName: data.fileName,
    title: data.title,
    type: data.artifactType,
  });
  break;
}
case "workspace:analyzing": {
  useOfficeStore.getState().setWorkspaceAnalyzing(data.agentId);
  break;
}
```

- [ ] **Step 3: Build**

Run: `npm run build -w client`

- [ ] **Step 4: Commit**

```bash
git add client/src/store.ts client/src/ws-client.ts
git commit -m "feat: add workspace feed state and WS event handlers"
```

---

### Task 8: ArtifactRenderers — formatted views per type

**Files:**
- Create: `client/src/components/ArtifactRenderers.tsx`

- [ ] **Step 1: Create renderers**

Create a single file with all type-specific renderers + a dispatcher. Each renderer parses the markdown content and shows it in a formatted card. Use the project's RPG aesthetic (Press Start 2P font, earth tones, rpg-panel-* classes).

Types to handle: `report`, `flow`, `incident`, `reference`, `note`, `pattern`, `artifact`.

The dispatcher `ArtifactViewer` receives `{ type, title, date, agent, content }` and routes to the right renderer. Unknown types render as plain markdown via `RpgMessageRenderer`.

Key styles: header with icon + title + date + agent badge, content area with type-specific formatting, border colors per type (green=report, blue=flow, red=incident, brown=note).

- [ ] **Step 2: Build**

Run: `npm run build -w client`

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ArtifactRenderers.tsx
git commit -m "feat: add formatted artifact renderers per type"
```

---

### Task 9: WorkspaceExplorer — full browser component

**Files:**
- Create: `client/src/components/WorkspaceExplorer.tsx`

- [ ] **Step 1: Create component**

Fetches workspace meta from `/api/workspace/:agentType`, shows section tabs with counts from `/_stats`, lists files per section, click on file fetches artifact and shows it via `ArtifactViewer`. Has "+ Nueva seccion" button that creates new section via `POST /_sections`.

Uses `SERVER_PORT` for all fetch calls. RPG aesthetic with section tabs styled like GitPanel sub-tabs.

- [ ] **Step 2: Build**

Run: `npm run build -w client`

- [ ] **Step 3: Commit**

```bash
git add client/src/components/WorkspaceExplorer.tsx
git commit -m "feat: add WorkspaceExplorer component"
```

---

### Task 10: WorkspaceLiveFeed — real-time save indicator

**Files:**
- Create: `client/src/components/WorkspaceLiveFeed.tsx`

- [ ] **Step 1: Create component**

Reads `workspaceFeed` and `workspaceAnalyzing` from store, filters by agentId prop. Shows a collapsible section with recent saves and analyzing indicator. Each item shows: check icon + section/filename + relative time.

- [ ] **Step 2: Build**

Run: `npm run build -w client`

- [ ] **Step 3: Commit**

```bash
git add client/src/components/WorkspaceLiveFeed.tsx
git commit -m "feat: add WorkspaceLiveFeed component for active agent tabs"
```

---

### Task 11: Integrate into AgentProfile and AgentTab

**Files:**
- Modify: `client/src/components/AgentProfile.tsx`
- Modify: `client/src/components/AgentTab.tsx`

- [ ] **Step 1: Add WorkspaceExplorer to AgentProfile**

After the last `Section` (dataSourcesUsed, around line 244), add:

```tsx
import { WorkspaceExplorer } from "./WorkspaceExplorer";

// After existing sections:
<WorkspaceExplorer agentType={agent.id} />
```

- [ ] **Step 2: Add WorkspaceLiveFeed to AgentTab**

Import and add between messages panel and prompt suggestions (around line 456):

```tsx
import { WorkspaceLiveFeed } from "./WorkspaceLiveFeed";

// After messages div, before prompt suggestions:
<WorkspaceLiveFeed agentId={agentProcessId} />
```

- [ ] **Step 3: Build and test**

Run: `npm run build -w client`

- [ ] **Step 4: Commit**

```bash
git add client/src/components/AgentProfile.tsx client/src/components/AgentTab.tsx
git commit -m "feat: integrate workspace explorer in profiles and live feed in agent tabs"
```

---

### Task 12: Integration testing

- [ ] **Step 1: Build all**

Run: `npm run build`

- [ ] **Step 2: Run tests**

Run: `npm test -w server`

- [ ] **Step 3: Manual verification**

- Connect a project with agents
- Check `.claude/oficina/workspaces/` directories created
- Open an agent profile → verify workspace explorer shows sections
- Launch an agent → verify live feed appears
- Agent uses Bash/Write → verify artifacts saved
- Click artifact → verify formatted view renders

- [ ] **Step 4: Commit if fixes needed**

```bash
git commit -m "feat: agent workspaces complete"
```
