# Visual Workflow Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a visual workflow editor using React Flow with custom pixel-art nodes, enabling users to create, edit, and monitor agent workflows through a drag-and-drop canvas.

**Architecture:** React Flow v12 with custom nodes/edges, YAML ↔ visual bidirectional converter, dual editor/execution mode. Workflows stored as YAML in connected project's `.claude/oficina/workflows/`. Dagre for auto-layout.

**Tech Stack:** @xyflow/react ^12, dagre, js-yaml, React 19, TypeScript, Express 5

**Spec:** `docs/superpowers/specs/2026-03-19-ui-fixes-workflow-editor-design.md` (Section 2)

---

## File Structure

```
shared/src/
  workflow-types.ts                  — MODIFY: add DataPort, extend StepDef/WorkflowDef/WorkflowSummary/StepExecution
  types.ts                           — MODIFY: add workflow:step-data to WSEvent union

server/src/
  routes.ts                          — MODIFY: add POST /api/workflows/save, GET /api/workflows/file/:filename, extend GET /api/workflows
  engine/workflow-orchestrator.ts     — MODIFY: emit workflow:step-data events

client/src/
  components/
    workflow/
      workflowStyles.ts              — CREATE: shared styles for pixel-art node theming
      workflowConverter.ts            — CREATE: serializeToYaml / parseToFlow bidirectional converter
      nodes/
        AgentStepNode.tsx             — CREATE: custom React Flow node for agent steps
        ActionStepNode.tsx            — CREATE: custom node for action steps
        GateNode.tsx                  — CREATE: custom node for gates
        DataNode.tsx                  — CREATE: custom node for initial data
      edges/
        AnimatedEdge.tsx              — CREATE: custom edge with data label
      WorkflowYamlPanel.tsx           — CREATE: side panel with YAML editor
      WorkflowEditor.tsx              — CREATE: main canvas wrapper + toolbar + modes
    WorkflowPanel.tsx                 — MODIFY: add "Crear" button, open editor for existing workflows
  store.ts                            — MODIFY: add workflow editor state
  ws-client.ts                        — MODIFY: handle workflow:step-data event
```

---

### Task 1: Install Dependencies

**Files:**
- Modify: `client/package.json`

- [ ] **Step 1: Install React Flow and dagre**

```bash
cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart
npm install -w client @xyflow/react dagre js-yaml
npm install -w client -D @types/dagre @types/js-yaml
```

Note: `js-yaml` is needed on the client for the YAML ↔ visual converter. It's already a server dependency but the client needs its own.

- [ ] **Step 2: Verify installation**

Run: `npm run build -w client 2>&1 | head -5`
Expected: Build starts without missing dependency errors.

- [ ] **Step 3: Commit**

```bash
git add client/package.json package-lock.json
git commit -m "chore: add @xyflow/react and dagre dependencies"
```

---

### Task 2: Extend Shared Types

**Files:**
- Modify: `shared/src/workflow-types.ts`
- Modify: `shared/src/types.ts`

- [ ] **Step 1: Add DataPort and extend StepDef in workflow-types.ts**

In `shared/src/workflow-types.ts`, add after the `GateDef` interface (line 11):

```typescript
export interface DataPort {
  name: string;
  description?: string;
}
```

Then extend `StepDef` (line 13) by adding these fields after `output?: string;` (line 23):

```typescript
  inputs?: DataPort[];
  outputs?: DataPort[];
  _meta?: {
    position?: { x: number; y: number };
    nodeType?: "agent" | "action" | "gate" | "data";
  };
```

Extend `WorkflowDef` (line 26) by adding after `on_failure`:

```typescript
  _meta?: {
    editorVersion?: number;
  };
```

Extend `WorkflowSummary` (line 59) by adding after `filename: string;`:

```typescript
  content?: string;
```

Extend `StepExecution` (line 38) by adding after `gateResponse?`:

```typescript
  outputData?: Record<string, string>;
```

- [ ] **Step 2: Add workflow:step-data to WSEvent union**

In `shared/src/types.ts`, find the `WSEvent` union (around line 64-66). Add after the `workflow:step-completed` line:

```typescript
  | { type: "workflow:step-data"; executionId: string; stepId: string; data: Record<string, string> }
```

- [ ] **Step 3: Build shared package**

Run: `npm run build -w shared`
Expected: Build succeeds with no type errors.

- [ ] **Step 4: Commit**

```bash
git add shared/src/workflow-types.ts shared/src/types.ts
git commit -m "feat: extend workflow types with DataPort, inputs/outputs, _meta, and step-data event"
```

---

### Task 3: Server Routes (Save, File, Extended List)

**Files:**
- Modify: `server/src/routes.ts`
- Modify: `server/src/engine/workflow-parser.ts`

- [ ] **Step 1: Add `parseWorkflowYaml` and content option to listWorkflows in workflow-parser.ts**

The existing `parseWorkflowFile(filePath)` reads from disk. We need a new function that parses raw YAML content directly, and update `listWorkflows` to optionally include raw content.

In `server/src/engine/workflow-parser.ts`:

1. Add a new function after the existing `parseWorkflowFile`:
```typescript
export function parseWorkflowYaml(content: string): WorkflowDef {
  return yaml.load(content) as WorkflowDef;
}
```

2. Update the existing `listWorkflows` signature to accept `includeContent`:
```typescript
export async function listWorkflows(projectPath: string, includeContent = false): Promise<WorkflowSummary[]> {
  const dir = join(projectPath, WORKFLOWS_DIR);
  const summaries: WorkflowSummary[] = [];

  try {
    const files = await readdir(dir);
    for (const file of files) {
      if (!file.endsWith(".yml") && !file.endsWith(".yaml")) continue;
      if (file.startsWith("_")) continue;
      try {
        const raw = await readFile(join(dir, file), "utf-8");
        const wf = parseWorkflowYaml(raw);
        const summary: WorkflowSummary = {
          name: wf.name, description: wf.description, trigger: wf.trigger,
          stepCount: wf.steps.length, variables: Object.keys(wf.variables || {}), filename: file,
        };
        if (includeContent) summary.content = raw;
        summaries.push(summary);
      } catch { /* skip invalid */ }
    }
  } catch { /* dir may not exist */ }

  return summaries;
}
```

Note: The barrel export at `server/src/engine/index.ts` line 4 does `export * from "./workflow-parser.js"` — this will automatically re-export the new `parseWorkflowYaml` function, no changes needed there. The updated `listWorkflows` signature is backward-compatible (default `includeContent = false`).

- [ ] **Step 2: Add save and file routes to routes.ts**

In `server/src/routes.ts`, after the existing `GET /api/workflows` route (line 717), add these new routes. Important: place them BEFORE the `POST /api/workflows/run` route to avoid conflicts:

```typescript
// Save workflow YAML
router.post("/api/workflows/save", async (req, res) => {
  const state = getState();
  if (!state) { res.status(400).json({ error: "No project connected" }); return; }
  const { filename, content } = req.body;
  if (!filename || typeof content !== "string") {
    res.status(400).json({ error: "filename and content required" }); return;
  }
  // Validate filename: no path traversal
  if (!/^[a-zA-Z0-9_\-]+\.ya?ml$/.test(filename)) {
    res.status(400).json({ error: "Invalid filename. Use alphanumeric characters, hyphens, underscores, and .yml/.yaml extension" }); return;
  }
  try {
    const { join: joinPath } = await import("path");
    const { mkdir, writeFile } = await import("fs/promises");
    const yaml = await import("js-yaml");
    // Parse to validate
    const parsed = yaml.load(content) as any;
    if (!parsed || !parsed.name || !parsed.steps) {
      res.status(400).json({ error: "Invalid workflow: must have name and steps" }); return;
    }
    // Validate DAG
    const { validateWorkflow, parseWorkflowYaml } = await import("./engine/workflow-parser.js");
    const wf = parseWorkflowYaml(content);
    const errors = validateWorkflow(wf);
    if (errors.length > 0) {
      res.status(400).json({ error: errors.join("; ") }); return;
    }
    // Write file
    const wfDir = joinPath(state.path, ".claude/oficina/workflows");
    await mkdir(wfDir, { recursive: true });
    await writeFile(joinPath(wfDir, filename), content, "utf-8");
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Get single workflow file content
router.get("/api/workflows/file/:filename", async (req, res) => {
  const state = getState();
  if (!state) { res.status(400).json({ error: "No project connected" }); return; }
  const { filename } = req.params;
  if (!/^[a-zA-Z0-9_\-]+\.ya?ml$/.test(filename)) {
    res.status(400).json({ error: "Invalid filename" }); return;
  }
  try {
    const { join: joinPath } = await import("path");
    const { readFile } = await import("fs/promises");
    const content = await readFile(joinPath(state.path, ".claude/oficina/workflows", filename), "utf-8");
    res.json({ filename, content });
  } catch {
    res.status(404).json({ error: "Workflow file not found" });
  }
});
```

- [ ] **Step 3: Update GET /api/workflows to support ?content=true**

Modify the existing `GET /api/workflows` route to pass through the content flag:

```typescript
router.get("/api/workflows", async (req, res) => {
  const state = getState();
  if (!state) { res.status(400).json({ error: "No project connected" }); return; }
  const includeContent = req.query.content === "true";
  const workflows = await listWorkflows(state.path, includeContent);
  res.json({ workflows });
});
```

- [ ] **Step 4: Build server**

Run: `npm run build -w server`
Expected: No type errors.

- [ ] **Step 5: Commit**

```bash
git add server/src/routes.ts server/src/engine/workflow-parser.ts
git commit -m "feat: add workflow save/file routes and content option on list"
```

---

### Task 4: Emit workflow:step-data from Orchestrator

**Files:**
- Modify: `server/src/engine/workflow-orchestrator.ts`

- [ ] **Step 1: Emit step-data event when a step completes with output**

In `server/src/engine/workflow-orchestrator.ts`, two changes are needed:

**Change 1:** After a step completes (where `runner.completeStep(stepDef.id, result.output)` is called), parse the output to extract structured data if the step has `outputs` defined:

```typescript
// After runner.completeStep(stepDef.id, result.output):
// Parse structured output data if step declares outputs
let outputData: Record<string, string> = {};
const stepDef = execution.steps.find(s => s.stepId === stepId);
if (stepDef && result.output) {
  // Try to extract JSON from ```json blocks
  const jsonMatch = result.output.match(/```json\s*([\s\S]*?)\s*```/);
  if (jsonMatch) {
    try {
      outputData = JSON.parse(jsonMatch[1]);
    } catch { /* fallback below */ }
  }
  // Fallback: store entire output as "result"
  if (Object.keys(outputData).length === 0) {
    outputData = { result: result.output.slice(0, 4000) };
  }
}
```

**Change 2:** After the `workflow:step-completed` broadcast (the orchestrator uses `broadcast` as the callback parameter name — verify in the actual file), emit the step-data event:

```typescript
// Broadcast step output data
if (Object.keys(outputData).length > 0) {
  broadcast({
    type: "workflow:step-data",
    executionId: execution.id,
    stepId,
    data: outputData,
  } as any);
}
```

**Important:** Check the actual variable names in `workflow-orchestrator.ts` — the broadcast function may be called `broadcast` or `broadcastFn`. The step ID variable may be accessed differently. Match the existing code patterns.

- [ ] **Step 2: Build server**

Run: `npm run build -w server`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add server/src/engine/workflow-orchestrator.ts
git commit -m "feat: emit workflow:step-data events on step completion"
```

---

### Task 5: Workflow Styles (Shared Theme)

**Files:**
- Create: `client/src/components/workflow/workflowStyles.ts`

- [ ] **Step 1: Create shared styles file**

```typescript
// Shared styles for pixel-art themed workflow editor nodes and edges
import type { CSSProperties } from "react";

export const NODE_COLORS = {
  bg: "#1e1e2e",
  bgHover: "#252540",
  border: "#3a3a4a",
  borderActive: "#53d8fb",
  text: "#e8dcc8",
  textSecondary: "#b8a88a",
  textMuted: "#8b7355",
  accent: "#c67b5c",
  cyan: "#53d8fb",
  green: "#4a7a4a",
  red: "#8b3a3a",
  gold: "#b8860b",
} as const;

export const STATUS_COLORS: Record<string, string> = {
  pending: "#8b7355",
  running: "#53d8fb",
  completed: "#4a7a4a",
  failed: "#8b3a3a",
  "gate-waiting": "#b8860b",
  skipped: "#555",
};

export const NODE_ICONS: Record<string, string> = {
  agent: "\u{1F916}",   // 🤖
  action: "\u26A1",      // ⚡
  gate: "\u{1F6A6}",    // 🚦
  data: "\u{1F4E6}",    // 📦
};

export const baseNodeStyle: CSSProperties = {
  background: NODE_COLORS.bg,
  border: `1px solid ${NODE_COLORS.border}`,
  borderRadius: 4,
  padding: 12,
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 10,
  color: NODE_COLORS.text,
  minWidth: 220,
  maxWidth: 300,
};

export const nodeHeaderStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  marginBottom: 8,
  paddingBottom: 6,
  borderBottom: `1px solid ${NODE_COLORS.border}`,
};

export const nodeTitleStyle: CSSProperties = {
  fontSize: 10,
  color: NODE_COLORS.text,
  fontWeight: "bold",
  flex: 1,
};

export const nodeFieldStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column" as const,
  gap: 3,
  marginBottom: 6,
};

export const nodeLabelStyle: CSSProperties = {
  fontSize: 8,
  color: NODE_COLORS.textMuted,
  letterSpacing: 1,
  textTransform: "uppercase" as const,
};

export const nodeInputStyle: CSSProperties = {
  background: "rgba(0,0,0,0.3)",
  border: `1px solid ${NODE_COLORS.border}`,
  borderRadius: 3,
  padding: "4px 8px",
  color: NODE_COLORS.text,
  fontFamily: '"Press Start 2P", monospace',
  fontSize: 9,
  outline: "none",
  width: "100%",
  boxSizing: "border-box" as const,
};

export const nodeSelectStyle: CSSProperties = {
  ...nodeInputStyle,
  cursor: "pointer",
  appearance: "none" as const,
  WebkitAppearance: "none" as const,
};

export const handleStyle = (side: "left" | "right"): CSSProperties => {
  const base: CSSProperties = {
    width: 10,
    height: 10,
    background: NODE_COLORS.cyan,
    border: `2px solid ${NODE_COLORS.bg}`,
    borderRadius: "50%",
  };
  if (side === "left") return { ...base, left: -5 };
  return { ...base, right: -5 };
};

export const portLabelStyle: CSSProperties = {
  fontSize: 7,
  color: NODE_COLORS.textMuted,
  whiteSpace: "nowrap" as const,
};

export const CANVAS_BG_COLOR = "#1a1a2e";
export const CANVAS_DOT_COLOR = "#2a2a3e";
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/workflow/workflowStyles.ts
git commit -m "feat: add shared workflow editor styles"
```

---

### Task 6: Custom Node — AgentStepNode

**Files:**
- Create: `client/src/components/workflow/nodes/AgentStepNode.tsx`

- [ ] **Step 1: Create AgentStepNode component**

```tsx
import { memo, useCallback } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  baseNodeStyle, nodeHeaderStyle, nodeTitleStyle, nodeFieldStyle,
  nodeLabelStyle, nodeInputStyle, nodeSelectStyle, handleStyle,
  portLabelStyle, NODE_ICONS, NODE_COLORS, STATUS_COLORS,
} from "../workflowStyles";

export interface AgentStepData extends Record<string, unknown> {
  label: string;
  agent: string;
  prompt: string;
  inputs: Array<{ name: string; description?: string }>;
  outputs: Array<{ name: string; description?: string }>;
  // Execution mode
  status?: string;
  outputData?: Record<string, string>;
  readOnly?: boolean;
  availableAgents?: string[];
}

type AgentStepNodeType = Node<AgentStepData, "agent">;

function AgentStepNodeInner({ data, id }: NodeProps<AgentStepNodeType>) {
  const { label, agent, prompt, inputs = [], outputs = [], status, outputData, readOnly, availableAgents = [] } = data;
  const borderColor = status ? (STATUS_COLORS[status] || NODE_COLORS.border) : NODE_COLORS.border;
  const isRunning = status === "running";

  const onChange = useCallback((field: string, value: string) => {
    if (data.readOnly) return;
    // React Flow data updates are handled by the parent via onNodesChange
    // We use a custom event to notify the editor
    window.dispatchEvent(new CustomEvent("workflow:node-update", { detail: { id, field, value } }));
  }, [id, data.readOnly]);

  return (
    <div style={{
      ...baseNodeStyle,
      borderColor,
      boxShadow: isRunning ? `0 0 12px ${STATUS_COLORS.running}40` : "none",
      animation: isRunning ? "pulse 1.5s ease-in-out infinite" : "none",
    }}>
      {/* Input handles */}
      {inputs.map((inp, i) => (
        <Handle
          key={`in-${inp.name}`}
          type="target"
          position={Position.Left}
          id={`in-${inp.name}`}
          style={{ ...handleStyle("left"), top: 80 + i * 20 }}
        />
      ))}

      {/* Header */}
      <div style={nodeHeaderStyle}>
        <span>{NODE_ICONS.agent}</span>
        {readOnly ? (
          <span style={nodeTitleStyle}>{label}</span>
        ) : (
          <input
            value={label}
            onChange={(e) => onChange("label", e.target.value)}
            style={{ ...nodeTitleStyle, background: "transparent", border: "none", outline: "none", fontFamily: "inherit" }}
          />
        )}
      </div>

      {/* Agent selector */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Agente</span>
        {readOnly ? (
          <span style={{ fontSize: 9, color: NODE_COLORS.accent }}>{agent}</span>
        ) : (
          <select
            value={agent}
            onChange={(e) => onChange("agent", e.target.value)}
            style={nodeSelectStyle}
          >
            <option value="">Seleccionar...</option>
            {availableAgents.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        )}
      </div>

      {/* Prompt */}
      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Prompt</span>
        {readOnly ? (
          <div style={{ fontSize: 8, color: NODE_COLORS.textSecondary, maxHeight: 60, overflow: "hidden" }}>{prompt}</div>
        ) : (
          <textarea
            value={prompt}
            onChange={(e) => onChange("prompt", e.target.value)}
            rows={3}
            style={{ ...nodeInputStyle, resize: "vertical", minHeight: 40 }}
          />
        )}
      </div>

      {/* Port labels */}
      {inputs.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 4 }}>
          <span style={nodeLabelStyle}>Inputs</span>
          {inputs.map((inp) => (
            <span key={inp.name} style={portLabelStyle} title={inp.description}>← {inp.name}</span>
          ))}
        </div>
      )}
      {outputs.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-end" }}>
          <span style={nodeLabelStyle}>Outputs</span>
          {outputs.map((out) => (
            <span key={out.name} style={portLabelStyle} title={out.description}>{out.name} →</span>
          ))}
        </div>
      )}

      {/* Execution output data */}
      {status && outputData && Object.keys(outputData).length > 0 && (
        <div style={{ marginTop: 8, paddingTop: 6, borderTop: `1px solid ${NODE_COLORS.border}` }}>
          <span style={nodeLabelStyle}>Resultado</span>
          {Object.entries(outputData).map(([k, v]) => (
            <div key={k} style={{ fontSize: 8, color: NODE_COLORS.textSecondary, marginTop: 2 }}>
              <span style={{ color: NODE_COLORS.accent }}>{k}:</span> {String(v).slice(0, 100)}
            </div>
          ))}
        </div>
      )}

      {/* Output handles */}
      {outputs.map((out, i) => (
        <Handle
          key={`out-${out.name}`}
          type="source"
          position={Position.Right}
          id={`out-${out.name}`}
          style={{ ...handleStyle("right"), top: 80 + i * 20 }}
        />
      ))}
    </div>
  );
}

export const AgentStepNode = memo(AgentStepNodeInner);
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/workflow/nodes/AgentStepNode.tsx
git commit -m "feat: add AgentStepNode custom React Flow node"
```

---

### Task 7: Custom Node — ActionStepNode

**Files:**
- Create: `client/src/components/workflow/nodes/ActionStepNode.tsx`

- [ ] **Step 1: Create ActionStepNode component**

```tsx
import { memo, useCallback } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  baseNodeStyle, nodeHeaderStyle, nodeTitleStyle, nodeFieldStyle,
  nodeLabelStyle, nodeInputStyle, nodeSelectStyle, handleStyle,
  portLabelStyle, NODE_ICONS, NODE_COLORS, STATUS_COLORS,
} from "../workflowStyles";

export interface ActionStepData extends Record<string, unknown> {
  label: string;
  action: string;
  command: string;
  inputs: Array<{ name: string; description?: string }>;
  outputs: Array<{ name: string; description?: string }>;
  status?: string;
  outputData?: Record<string, string>;
  readOnly?: boolean;
}

type ActionStepNodeType = Node<ActionStepData, "action">;

const ACTIONS = ["run-command", "git-commit", "git-branch"];

function ActionStepNodeInner({ data, id }: NodeProps<ActionStepNodeType>) {
  const { label, action, command, inputs = [], outputs = [], status, outputData, readOnly } = data;
  const borderColor = status ? (STATUS_COLORS[status] || NODE_COLORS.border) : NODE_COLORS.border;
  const isRunning = status === "running";

  const onChange = useCallback((field: string, value: string) => {
    if (readOnly) return;
    window.dispatchEvent(new CustomEvent("workflow:node-update", { detail: { id, field, value } }));
  }, [id, readOnly]);

  return (
    <div style={{
      ...baseNodeStyle,
      borderColor,
      boxShadow: isRunning ? `0 0 12px ${STATUS_COLORS.running}40` : "none",
    }}>
      {inputs.map((inp, i) => (
        <Handle key={`in-${inp.name}`} type="target" position={Position.Left}
          id={`in-${inp.name}`} style={{ ...handleStyle("left"), top: 70 + i * 20 }} />
      ))}

      <div style={nodeHeaderStyle}>
        <span>{NODE_ICONS.action}</span>
        {readOnly ? (
          <span style={nodeTitleStyle}>{label}</span>
        ) : (
          <input value={label} onChange={(e) => onChange("label", e.target.value)}
            style={{ ...nodeTitleStyle, background: "transparent", border: "none", outline: "none", fontFamily: "inherit" }} />
        )}
      </div>

      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Accion</span>
        {readOnly ? (
          <span style={{ fontSize: 9, color: NODE_COLORS.accent }}>{action}</span>
        ) : (
          <select value={action} onChange={(e) => onChange("action", e.target.value)} style={nodeSelectStyle}>
            {ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        )}
      </div>

      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Comando</span>
        {readOnly ? (
          <div style={{ fontSize: 8, color: NODE_COLORS.textSecondary }}>{command}</div>
        ) : (
          <input value={command} onChange={(e) => onChange("command", e.target.value)} style={nodeInputStyle} placeholder="npm test..." />
        )}
      </div>

      {inputs.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: 4 }}>
          <span style={nodeLabelStyle}>Inputs</span>
          {inputs.map((inp) => <span key={inp.name} style={portLabelStyle}>← {inp.name}</span>)}
        </div>
      )}
      {outputs.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-end" }}>
          <span style={nodeLabelStyle}>Outputs</span>
          {outputs.map((out) => <span key={out.name} style={portLabelStyle}>{out.name} →</span>)}
        </div>
      )}

      {status && outputData && Object.keys(outputData).length > 0 && (
        <div style={{ marginTop: 8, paddingTop: 6, borderTop: `1px solid ${NODE_COLORS.border}` }}>
          <span style={nodeLabelStyle}>Resultado</span>
          {Object.entries(outputData).map(([k, v]) => (
            <div key={k} style={{ fontSize: 8, color: NODE_COLORS.textSecondary, marginTop: 2 }}>
              <span style={{ color: NODE_COLORS.accent }}>{k}:</span> {String(v).slice(0, 100)}
            </div>
          ))}
        </div>
      )}

      {outputs.map((out, i) => (
        <Handle key={`out-${out.name}`} type="source" position={Position.Right}
          id={`out-${out.name}`} style={{ ...handleStyle("right"), top: 70 + i * 20 }} />
      ))}
    </div>
  );
}

export const ActionStepNode = memo(ActionStepNodeInner);
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/workflow/nodes/ActionStepNode.tsx
git commit -m "feat: add ActionStepNode custom React Flow node"
```

---

### Task 8: Custom Node — GateNode

**Files:**
- Create: `client/src/components/workflow/nodes/GateNode.tsx`

- [ ] **Step 1: Create GateNode component**

```tsx
import { memo, useCallback } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  baseNodeStyle, nodeHeaderStyle, nodeTitleStyle, nodeFieldStyle,
  nodeLabelStyle, nodeInputStyle, nodeSelectStyle, handleStyle,
  NODE_ICONS, NODE_COLORS, STATUS_COLORS,
} from "../workflowStyles";

export interface GateNodeData extends Record<string, unknown> {
  label: string;
  gateType: string; // "approval" | "test-pass" | "auto"
  message: string;
  status?: string;
  readOnly?: boolean;
  onApprove?: () => void;
  onReject?: () => void;
}

type GateNodeType = Node<GateNodeData, "gate">;

const GATE_TYPES = ["approval", "test-pass", "auto"];

function GateNodeInner({ data, id }: NodeProps<GateNodeType>) {
  const { label, gateType, message, status, readOnly, onApprove, onReject } = data;
  const borderColor = status ? (STATUS_COLORS[status] || NODE_COLORS.border) : NODE_COLORS.gold;
  const isWaiting = status === "gate-waiting";

  const onChange = useCallback((field: string, value: string) => {
    if (readOnly) return;
    window.dispatchEvent(new CustomEvent("workflow:node-update", { detail: { id, field, value } }));
  }, [id, readOnly]);

  return (
    <div style={{
      ...baseNodeStyle,
      borderColor,
      minWidth: 180,
      boxShadow: isWaiting ? `0 0 16px ${NODE_COLORS.gold}60` : "none",
    }}>
      <Handle type="target" position={Position.Left} id="in" style={handleStyle("left")} />

      <div style={nodeHeaderStyle}>
        <span>{NODE_ICONS.gate}</span>
        {readOnly ? (
          <span style={nodeTitleStyle}>{label}</span>
        ) : (
          <input value={label} onChange={(e) => onChange("label", e.target.value)}
            style={{ ...nodeTitleStyle, background: "transparent", border: "none", outline: "none", fontFamily: "inherit" }} />
        )}
      </div>

      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Tipo</span>
        {readOnly ? (
          <span style={{ fontSize: 9, color: NODE_COLORS.gold }}>{gateType}</span>
        ) : (
          <select value={gateType} onChange={(e) => onChange("gateType", e.target.value)} style={nodeSelectStyle}>
            {GATE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        )}
      </div>

      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Mensaje</span>
        {readOnly ? (
          <div style={{ fontSize: 8, color: NODE_COLORS.textSecondary }}>{message}</div>
        ) : (
          <input value={message} onChange={(e) => onChange("message", e.target.value)}
            style={nodeInputStyle} placeholder="Mensaje de aprobacion..." />
        )}
      </div>

      {/* Approval buttons in execution mode */}
      {isWaiting && (
        <div style={{ display: "flex", gap: 6, marginTop: 8, justifyContent: "center" }}>
          <button onClick={onApprove} style={{
            background: NODE_COLORS.green, color: "#fff", border: "none", borderRadius: 3,
            padding: "4px 12px", fontSize: 9, cursor: "pointer", fontFamily: "inherit",
          }}>
            Aprobar
          </button>
          <button onClick={onReject} style={{
            background: NODE_COLORS.red, color: "#fff", border: "none", borderRadius: 3,
            padding: "4px 12px", fontSize: 9, cursor: "pointer", fontFamily: "inherit",
          }}>
            Rechazar
          </button>
        </div>
      )}

      <Handle type="source" position={Position.Right} id="out" style={handleStyle("right")} />
    </div>
  );
}

export const GateNode = memo(GateNodeInner);
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/workflow/nodes/GateNode.tsx
git commit -m "feat: add GateNode custom React Flow node with approval UI"
```

---

### Task 9: Custom Node — DataNode

**Files:**
- Create: `client/src/components/workflow/nodes/DataNode.tsx`

- [ ] **Step 1: Create DataNode component**

```tsx
import { memo, useCallback } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  baseNodeStyle, nodeHeaderStyle, nodeTitleStyle, nodeFieldStyle,
  nodeLabelStyle, nodeInputStyle, handleStyle, portLabelStyle,
  NODE_ICONS, NODE_COLORS,
} from "../workflowStyles";

export interface DataNodeData extends Record<string, unknown> {
  label: string;
  fields: Array<{ key: string; value: string }>;
  readOnly?: boolean;
}

type DataNodeType = Node<DataNodeData, "data">;

function DataNodeInner({ data, id }: NodeProps<DataNodeType>) {
  const { label, fields = [], readOnly } = data;

  const onChange = useCallback((field: string, value: any) => {
    if (readOnly) return;
    window.dispatchEvent(new CustomEvent("workflow:node-update", { detail: { id, field, value } }));
  }, [id, readOnly]);

  const addField = useCallback(() => {
    onChange("fields", [...fields, { key: "", value: "" }]);
  }, [fields, onChange]);

  const updateField = useCallback((index: number, prop: "key" | "value", val: string) => {
    const updated = [...fields];
    updated[index] = { ...updated[index], [prop]: val };
    onChange("fields", updated);
  }, [fields, onChange]);

  const removeField = useCallback((index: number) => {
    onChange("fields", fields.filter((_, i) => i !== index));
  }, [fields, onChange]);

  return (
    <div style={{ ...baseNodeStyle, borderColor: NODE_COLORS.cyan, minWidth: 200 }}>
      <div style={nodeHeaderStyle}>
        <span>{NODE_ICONS.data}</span>
        {readOnly ? (
          <span style={nodeTitleStyle}>{label}</span>
        ) : (
          <input value={label} onChange={(e) => onChange("label", e.target.value)}
            style={{ ...nodeTitleStyle, background: "transparent", border: "none", outline: "none", fontFamily: "inherit" }} />
        )}
      </div>

      <div style={nodeFieldStyle}>
        <span style={nodeLabelStyle}>Variables</span>
        {fields.map((f, i) => (
          <div key={i} style={{ display: "flex", gap: 4, alignItems: "center" }}>
            {readOnly ? (
              <>
                <span style={{ fontSize: 9, color: NODE_COLORS.accent, minWidth: 60 }}>{f.key}:</span>
                <span style={{ fontSize: 9, color: NODE_COLORS.textSecondary }}>{f.value}</span>
              </>
            ) : (
              <>
                <input value={f.key} onChange={(e) => updateField(i, "key", e.target.value)}
                  placeholder="clave" style={{ ...nodeInputStyle, width: "40%" }} />
                <input value={f.value} onChange={(e) => updateField(i, "value", e.target.value)}
                  placeholder="valor" style={{ ...nodeInputStyle, width: "40%" }} />
                <button onClick={() => removeField(i)}
                  style={{ background: "none", border: "none", color: NODE_COLORS.red, cursor: "pointer", fontSize: 12, padding: 0 }}>
                  ×
                </button>
              </>
            )}
          </div>
        ))}
        {!readOnly && (
          <button onClick={addField} style={{
            background: "rgba(83,216,251,0.1)", border: `1px dashed ${NODE_COLORS.cyan}`,
            borderRadius: 3, color: NODE_COLORS.cyan, fontSize: 8, padding: "3px 8px",
            cursor: "pointer", marginTop: 4, fontFamily: "inherit",
          }}>
            + Agregar campo
          </button>
        )}
      </div>

      {/* Output handles for each field */}
      <div style={{ display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-end" }}>
        <span style={nodeLabelStyle}>Outputs</span>
        {fields.filter(f => f.key).map((f) => (
          <span key={f.key} style={portLabelStyle}>{f.key} →</span>
        ))}
      </div>

      {fields.filter(f => f.key).map((f, i) => (
        <Handle key={`out-${f.key}`} type="source" position={Position.Right}
          id={`out-${f.key}`} style={{ ...handleStyle("right"), top: 100 + i * 20 }} />
      ))}
    </div>
  );
}

export const DataNode = memo(DataNodeInner);
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/workflow/nodes/DataNode.tsx
git commit -m "feat: add DataNode custom React Flow node with dynamic fields"
```

---

### Task 10: Custom Edge — AnimatedEdge

**Files:**
- Create: `client/src/components/workflow/edges/AnimatedEdge.tsx`

- [ ] **Step 1: Create AnimatedEdge component**

```tsx
import { memo } from "react";
import { BaseEdge, getSmoothStepPath, type EdgeProps } from "@xyflow/react";
import { NODE_COLORS } from "../workflowStyles";

export interface AnimatedEdgeData {
  label?: string;
  completed?: boolean;
}

function AnimatedEdgeInner({
  id, sourceX, sourceY, targetX, targetY,
  sourcePosition, targetPosition, data, style,
}: EdgeProps & { data?: AnimatedEdgeData }) {
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX, sourceY, targetX, targetY,
    sourcePosition, targetPosition,
    borderRadius: 8,
  });

  const color = data?.completed ? NODE_COLORS.green : NODE_COLORS.cyan;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: color,
          strokeWidth: 2,
          strokeDasharray: data?.completed ? "none" : "6 3",
          ...style,
        }}
      />
      {data?.label && (
        <foreignObject
          x={labelX - 40} y={labelY - 10}
          width={80} height={20}
          style={{ overflow: "visible", pointerEvents: "none" }}
        >
          <div style={{
            background: "rgba(30,30,46,0.9)",
            border: `1px solid ${NODE_COLORS.border}`,
            borderRadius: 3,
            padding: "1px 6px",
            fontSize: 7,
            color: NODE_COLORS.textMuted,
            textAlign: "center",
            fontFamily: '"Press Start 2P", monospace',
            whiteSpace: "nowrap",
          }}>
            {data.label}
          </div>
        </foreignObject>
      )}
    </>
  );
}

export const AnimatedEdge = memo(AnimatedEdgeInner);
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/workflow/edges/AnimatedEdge.tsx
git commit -m "feat: add AnimatedEdge with data labels and status colors"
```

---

### Task 11: Workflow Converter (YAML ↔ React Flow)

**Files:**
- Create: `client/src/components/workflow/workflowConverter.ts`

- [ ] **Step 1: Create bidirectional converter**

```typescript
import * as dagre from "dagre";
import * as yaml from "js-yaml";
import type { Node, Edge } from "@xyflow/react";
import type { WorkflowDef, StepDef } from "@oficina/shared";

// ─── YAML → React Flow ────────────────────────────────────

export function parseToFlow(yamlContent: string): { nodes: Node[]; edges: Edge[]; workflowMeta: { name: string; description: string; trigger: string; variables: Record<string, string> } } {
  const wf = yaml.load(yamlContent) as WorkflowDef;
  if (!wf || !wf.steps) throw new Error("Invalid workflow YAML");

  const nodes: Node[] = [];
  const edges: Edge[] = [];

  for (const step of wf.steps) {
    const nodeType = resolveNodeType(step);
    const position = step._meta?.position || { x: 0, y: 0 };

    const node: Node = {
      id: step.id,
      type: nodeType,
      position,
      data: buildNodeData(step, nodeType),
    };
    nodes.push(node);

    // Create edges from depends_on
    if (step.depends_on) {
      for (const dep of step.depends_on) {
        edges.push({
          id: `${dep}->${step.id}`,
          source: dep,
          target: step.id,
          type: "animated",
          data: {},
        });
      }
    }
  }

  // Auto-layout if no positions stored
  const hasPositions = wf.steps.some((s) => s._meta?.position);
  if (!hasPositions) {
    applyDagreLayout(nodes, edges);
  }

  return {
    nodes,
    edges,
    workflowMeta: {
      name: wf.name || "Nuevo Workflow",
      description: wf.description || "",
      trigger: wf.trigger || "manual",
      variables: wf.variables || {},
    },
  };
}

function resolveNodeType(step: StepDef): string {
  if (step._meta?.nodeType) return step._meta.nodeType;
  if (step.gate && !step.agent && !step.action) return "gate";
  if (step.action) return "action";
  return "agent";
}

function buildNodeData(step: StepDef, nodeType: string): Record<string, any> {
  const base = {
    label: step.id,
    inputs: step.inputs || [],
    outputs: step.outputs || [],
  };

  switch (nodeType) {
    case "agent":
      return { ...base, agent: step.agent || "", prompt: step.prompt || "" };
    case "action":
      return { ...base, action: step.action || "run-command", command: step.command || "" };
    case "gate":
      return { ...base, gateType: step.gate?.type || "approval", message: step.gate?.message || "" };
    case "data":
      return {
        ...base,
        fields: Object.entries(step._meta || {}).length > 0
          ? [] // Data nodes store fields differently
          : [],
      };
    default:
      return base;
  }
}

function applyDagreLayout(nodes: Node[], edges: Edge[]) {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", nodesep: 60, ranksep: 120, marginx: 40, marginy: 40 });

  for (const node of nodes) {
    g.setNode(node.id, { width: 260, height: 180 });
  }
  for (const edge of edges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  for (const node of nodes) {
    const pos = g.node(node.id);
    if (pos) {
      node.position = { x: pos.x - 130, y: pos.y - 90 };
    }
  }
}

// ─── React Flow → YAML ────────────────────────────────────

export function serializeToYaml(
  nodes: Node[],
  edges: Edge[],
  meta: { name: string; description: string; trigger: string; variables: Record<string, string> },
): string {
  const steps: any[] = [];

  for (const node of nodes) {
    const step: any = { id: node.id };
    const d = node.data as Record<string, any>;

    switch (node.type) {
      case "agent":
        if (d.agent) step.agent = d.agent;
        if (d.prompt) step.prompt = d.prompt;
        break;
      case "action":
        step.action = d.action || "run-command";
        if (d.command) step.command = d.command;
        break;
      case "gate":
        step.gate = { type: d.gateType || "approval" };
        if (d.message) step.gate.message = d.message;
        break;
      case "data":
        // Data nodes are special — their fields become workflow variables
        break;
    }

    // Dependencies from edges
    const deps = edges.filter((e) => e.target === node.id).map((e) => e.source);
    if (deps.length > 0) step.depends_on = deps;

    // Inputs/outputs
    if (d.inputs?.length > 0) step.inputs = d.inputs;
    if (d.outputs?.length > 0) step.outputs = d.outputs;

    // Position metadata
    step._meta = {
      position: { x: Math.round(node.position.x), y: Math.round(node.position.y) },
      nodeType: node.type,
    };

    steps.push(step);
  }

  // Collect variables from data nodes
  const variables: Record<string, string> = { ...meta.variables };
  for (const node of nodes) {
    if (node.type === "data") {
      const fields = (node.data as any).fields || [];
      for (const f of fields) {
        if (f.key) variables[f.key] = f.value || "";
      }
    }
  }

  const workflow: any = {
    name: meta.name,
    description: meta.description,
    trigger: meta.trigger,
    variables,
    _meta: { editorVersion: 1 },
    steps,
  };

  return yaml.dump(workflow, { lineWidth: -1, noRefs: true, quotingType: '"' });
}

// ─── Cycle Detection ───────────────────────────────────────

export function wouldCreateCycle(edges: Edge[], source: string, target: string): boolean {
  // DFS from target to see if we can reach source
  const adjacency = new Map<string, string[]>();
  for (const e of edges) {
    if (!adjacency.has(e.source)) adjacency.set(e.source, []);
    adjacency.get(e.source)!.push(e.target);
  }
  // Add the proposed edge
  if (!adjacency.has(source)) adjacency.set(source, []);
  adjacency.get(source)!.push(target);

  const visited = new Set<string>();
  const stack = [target];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === source) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const next of adjacency.get(curr) || []) {
      stack.push(next);
    }
  }
  return false;
}
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/workflow/workflowConverter.ts
git commit -m "feat: add bidirectional YAML ↔ React Flow converter with dagre layout"
```

---

### Task 12: YAML Side Panel

**Files:**
- Create: `client/src/components/workflow/WorkflowYamlPanel.tsx`

- [ ] **Step 1: Create YAML editor panel**

```tsx
import { useState, useEffect, useRef } from "react";
import { NODE_COLORS } from "./workflowStyles";

interface Props {
  yamlContent: string;
  onChange: (content: string) => void;
  error?: string;
}

export function WorkflowYamlPanel({ yamlContent, onChange, error }: Props) {
  const [localContent, setLocalContent] = useState(yamlContent);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    setLocalContent(yamlContent);
  }, [yamlContent]);

  const handleChange = (value: string) => {
    setLocalContent(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => onChange(value), 500);
  };

  return (
    <div style={{
      display: "flex", flexDirection: "column", height: "100%",
      background: NODE_COLORS.bg, borderLeft: `1px solid ${NODE_COLORS.border}`,
    }}>
      <div style={{
        padding: "8px 12px", borderBottom: `1px solid ${NODE_COLORS.border}`,
        fontSize: 10, color: NODE_COLORS.textMuted, letterSpacing: 1,
        fontFamily: '"Press Start 2P", monospace',
      }}>
        YAML
      </div>
      <textarea
        value={localContent}
        onChange={(e) => handleChange(e.target.value)}
        spellCheck={false}
        style={{
          flex: 1,
          background: "transparent",
          color: NODE_COLORS.text,
          fontFamily: "var(--oficina-font-mono, 'JetBrains Mono', monospace)",
          fontSize: 12,
          padding: 12,
          border: "none",
          outline: "none",
          resize: "none",
          lineHeight: 1.6,
          tabSize: 2,
        }}
      />
      {error && (
        <div style={{
          padding: "6px 12px",
          background: "rgba(139,58,58,0.2)",
          color: "#f87171",
          fontSize: 9,
          fontFamily: "var(--oficina-font-mono)",
          borderTop: `1px solid ${NODE_COLORS.red}`,
        }}>
          {error}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/workflow/WorkflowYamlPanel.tsx
git commit -m "feat: add WorkflowYamlPanel with debounced editing and error display"
```

---

### Task 13: Main WorkflowEditor Component

**Files:**
- Create: `client/src/components/workflow/WorkflowEditor.tsx`

- [ ] **Step 1: Create the main editor component**

This is the largest component. It combines React Flow canvas, toolbar, dual mode, and all custom nodes.

```tsx
import { useState, useCallback, useEffect, useRef } from "react";
import {
  ReactFlow, Background, MiniMap, Controls, BackgroundVariant,
  addEdge, useNodesState, useEdgesState,
  type Connection, type Node, type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { SERVER_PORT } from "@oficina/shared";
import { AgentStepNode } from "./nodes/AgentStepNode";
import { ActionStepNode } from "./nodes/ActionStepNode";
import { GateNode } from "./nodes/GateNode";
import { DataNode } from "./nodes/DataNode";
import { AnimatedEdge } from "./edges/AnimatedEdge";
import { WorkflowYamlPanel } from "./WorkflowYamlPanel";
import { parseToFlow, serializeToYaml, wouldCreateCycle } from "./workflowConverter";
import { NODE_COLORS, CANVAS_BG_COLOR, CANVAS_DOT_COLOR } from "./workflowStyles";

const nodeTypes = {
  agent: AgentStepNode,
  action: ActionStepNode,
  gate: GateNode,
  data: DataNode,
};

const edgeTypes = {
  animated: AnimatedEdge,
};

interface Props {
  filename?: string;  // If editing existing workflow
  onClose: () => void;
  executionId?: string;  // If viewing active execution
}

export function WorkflowEditor({ filename, onClose, executionId }: Props) {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [meta, setMeta] = useState({ name: "Nuevo Workflow", description: "", trigger: "manual", variables: {} as Record<string, string> });
  const [showYaml, setShowYaml] = useState(false);
  const [yamlContent, setYamlContent] = useState("");
  const [yamlError, setYamlError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");
  const [isExecutionMode, setIsExecutionMode] = useState(!!executionId);
  const [availableAgents, setAvailableAgents] = useState<string[]>([]);
  const nodeIdCounter = useRef(1);

  // Load workflow if editing existing
  useEffect(() => {
    if (filename) {
      fetch(`http://localhost:${SERVER_PORT}/api/workflows/file/${filename}`)
        .then(r => r.json())
        .then(data => {
          if (data.content) {
            const { nodes: n, edges: e, workflowMeta } = parseToFlow(data.content);
            setNodes(n);
            setEdges(e);
            setMeta(workflowMeta);
            setYamlContent(data.content);
          }
        })
        .catch(() => {});
    }
  }, [filename]);

  // Fetch available agents for dropdowns
  useEffect(() => {
    fetch(`http://localhost:${SERVER_PORT}/api/agents`)
      .then(r => r.json())
      .then(data => {
        const names = (data.agents || []).map((a: any) => a.name || a.id);
        setAvailableAgents(names);
      })
      .catch(() => {});
  }, []);

  // Listen for node data updates from custom nodes
  useEffect(() => {
    const handler = (e: Event) => {
      const { id, field, value } = (e as CustomEvent).detail;
      setNodes(nds => nds.map(n => {
        if (n.id !== id) return n;
        return { ...n, data: { ...n.data, [field]: value } };
      }));
    };
    window.addEventListener("workflow:node-update", handler);
    return () => window.removeEventListener("workflow:node-update", handler);
  }, [setNodes]);

  // Flag to suppress YAML regeneration when change comes from YAML panel
  const yamlSourceRef = useRef(false);

  // Sync YAML when nodes/edges change (but not when change came from YAML panel)
  useEffect(() => {
    if (!isExecutionMode && nodes.length > 0 && !yamlSourceRef.current) {
      const yml = serializeToYaml(nodes, edges, meta);
      setYamlContent(yml);
    }
    yamlSourceRef.current = false;
  }, [nodes, edges, meta, isExecutionMode]);

  // Connection with cycle check
  const onConnect = useCallback((connection: Connection) => {
    if (wouldCreateCycle(edges, connection.source!, connection.target!)) {
      setSaveMsg("No se puede crear ciclo");
      setTimeout(() => setSaveMsg(""), 2000);
      return;
    }
    setEdges(eds => addEdge({ ...connection, type: "animated", data: {} }, eds));
  }, [edges, setEdges]);

  const isValidConnection = useCallback((connection: Connection) => {
    return !wouldCreateCycle(edges, connection.source!, connection.target!);
  }, [edges]);

  // Add node
  const addNode = useCallback((type: string) => {
    const id = `step-${nodeIdCounter.current++}`;
    const baseData: any = { label: id, inputs: [], outputs: [], availableAgents };

    let data: any;
    switch (type) {
      case "agent":
        data = { ...baseData, agent: "", prompt: "" };
        break;
      case "action":
        data = { ...baseData, action: "run-command", command: "" };
        break;
      case "gate":
        data = { ...baseData, gateType: "approval", message: "" };
        break;
      case "data":
        data = { ...baseData, fields: [{ key: "", value: "" }] };
        break;
      default:
        return;
    }

    const newNode: Node = {
      id,
      type,
      position: { x: 100 + Math.random() * 200, y: 100 + Math.random() * 200 },
      data,
    };
    setNodes(nds => [...nds, newNode]);
  }, [setNodes, availableAgents]);

  // Save workflow
  const save = useCallback(async () => {
    setSaving(true);
    setSaveMsg("");
    const yml = serializeToYaml(nodes, edges, meta);
    const fname = filename || `${meta.name.toLowerCase().replace(/\s+/g, "-")}.yml`;
    try {
      const res = await fetch(`http://localhost:${SERVER_PORT}/api/workflows/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: fname, content: yml }),
      });
      const data = await res.json();
      if (res.ok) {
        setSaveMsg("Guardado");
        setTimeout(() => setSaveMsg(""), 2000);
      } else {
        setSaveMsg(data.error || "Error al guardar");
      }
    } catch {
      setSaveMsg("Error de red");
    }
    setSaving(false);
  }, [nodes, edges, meta, filename]);

  // Execute workflow
  const execute = useCallback(async () => {
    await save();
    const fname = filename || `${meta.name.toLowerCase().replace(/\s+/g, "-")}.yml`;
    // Collect variables from data nodes
    const variables: Record<string, string> = {};
    for (const node of nodes) {
      if (node.type === "data") {
        const fields = (node.data as any).fields || [];
        for (const f of fields) {
          if (f.key) variables[f.key] = f.value || "";
        }
      }
    }
    try {
      const res = await fetch(`http://localhost:${SERVER_PORT}/api/workflows/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: fname, variables }),
      });
      if (res.ok) {
        setIsExecutionMode(true);
        // Mark all nodes as read-only
        setNodes(nds => nds.map(n => ({ ...n, data: { ...n.data, readOnly: true, status: "pending" } })));
      }
    } catch {
      setSaveMsg("Error ejecutando workflow");
    }
  }, [save, nodes, filename, meta, setNodes]);

  // Handle YAML panel edits — set flag to prevent sync loop
  const onYamlChange = useCallback((content: string) => {
    setYamlError("");
    try {
      yamlSourceRef.current = true;  // Suppress YAML regeneration from nodes/edges change
      const { nodes: n, edges: e, workflowMeta } = parseToFlow(content);
      setNodes(n);
      setEdges(e);
      setMeta(workflowMeta);
      setYamlContent(content);
    } catch (err: any) {
      setYamlError(err.message || "YAML invalido");
    }
  }, [setNodes, setEdges]);

  // Inject availableAgents into agent nodes
  const nodesWithAgents = nodes.map(n =>
    n.type === "agent" ? { ...n, data: { ...n.data, availableAgents } } : n
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: CANVAS_BG_COLOR }}>
      {/* Toolbar */}
      <div style={{
        display: "flex", alignItems: "center", gap: 8, padding: "8px 12px",
        borderBottom: `1px solid ${NODE_COLORS.border}`,
        background: NODE_COLORS.bg,
        fontFamily: '"Press Start 2P", monospace',
      }}>
        <button onClick={onClose} style={toolbarBtnStyle} title="Volver a la lista">
          ← Volver
        </button>

        {/* Workflow name */}
        <input
          value={meta.name}
          onChange={(e) => setMeta(m => ({ ...m, name: e.target.value }))}
          disabled={isExecutionMode}
          style={{
            background: "transparent", border: "none", outline: "none",
            color: NODE_COLORS.accent, fontSize: 11, fontFamily: "inherit",
            flex: 1, minWidth: 120,
          }}
        />

        <div style={{ flex: 1 }} />

        {!isExecutionMode && (
          <>
            {/* Add node dropdown */}
            <div style={{ position: "relative" }}>
              <AddNodeDropdown onAdd={addNode} />
            </div>
            <button onClick={save} disabled={saving} style={toolbarBtnStyle}>
              {saving ? "..." : "Guardar"}
            </button>
            <button onClick={execute} style={{ ...toolbarBtnStyle, background: NODE_COLORS.green, color: "#fff" }}>
              Ejecutar
            </button>
          </>
        )}

        {isExecutionMode && (
          <button onClick={() => {
            setIsExecutionMode(false);
            setNodes(nds => nds.map(n => ({ ...n, data: { ...n.data, readOnly: false, status: undefined } })));
          }} style={toolbarBtnStyle}>
            Volver a editar
          </button>
        )}

        <button
          onClick={() => setShowYaml(!showYaml)}
          style={{ ...toolbarBtnStyle, background: showYaml ? NODE_COLORS.cyan + "30" : "transparent" }}
        >
          YAML
        </button>

        {saveMsg && (
          <span style={{
            fontSize: 8,
            color: saveMsg === "Guardado" ? NODE_COLORS.green : NODE_COLORS.red,
          }}>
            {saveMsg}
          </span>
        )}
      </div>

      {/* Canvas + YAML side panel */}
      <div style={{ flex: 1, display: "flex" }}>
        <div style={{ flex: 1 }}>
          <ReactFlow
            nodes={nodesWithAgents}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            defaultEdgeOptions={{ type: "animated" }}
            snapToGrid
            snapGrid={[20, 20]}
            fitView
            nodesDraggable={!isExecutionMode}
            nodesConnectable={!isExecutionMode}
            elementsSelectable={!isExecutionMode}
          >
            <Background variant={BackgroundVariant.Dots} color={CANVAS_DOT_COLOR} gap={20} size={1} />
            <MiniMap
              style={{ background: NODE_COLORS.bg, border: `1px solid ${NODE_COLORS.border}` }}
              nodeColor={(n) => {
                const s = (n.data as any)?.status;
                if (s && s in { pending: 1, running: 1, completed: 1, failed: 1 }) {
                  return ({ pending: "#8b7355", running: "#53d8fb", completed: "#4a7a4a", failed: "#8b3a3a" } as any)[s];
                }
                return NODE_COLORS.border;
              }}
            />
            <Controls style={{ button: { background: NODE_COLORS.bg, color: NODE_COLORS.text, border: `1px solid ${NODE_COLORS.border}` } } as any} />
          </ReactFlow>
        </div>

        {showYaml && (
          <div style={{ width: 360 }}>
            <WorkflowYamlPanel
              yamlContent={yamlContent}
              onChange={onYamlChange}
              error={yamlError}
            />
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Add Node Dropdown ──────────────────────────────────────

function AddNodeDropdown({ onAdd }: { onAdd: (type: string) => void }) {
  const [open, setOpen] = useState(false);
  const items = [
    { type: "agent", label: "Agent Step", icon: "\u{1F916}" },
    { type: "action", label: "Action Step", icon: "\u26A1" },
    { type: "gate", label: "Gate", icon: "\u{1F6A6}" },
    { type: "data", label: "Datos", icon: "\u{1F4E6}" },
  ];

  return (
    <div style={{ position: "relative" }}>
      <button onClick={() => setOpen(!open)} style={toolbarBtnStyle}>
        + Agregar Step
      </button>
      {open && (
        <div style={{
          position: "absolute", top: "100%", left: 0, marginTop: 4,
          background: NODE_COLORS.bg, border: `1px solid ${NODE_COLORS.border}`,
          borderRadius: 4, overflow: "hidden", zIndex: 100, minWidth: 160,
        }}>
          {items.map((item) => (
            <button
              key={item.type}
              onClick={() => { onAdd(item.type); setOpen(false); }}
              style={{
                display: "flex", alignItems: "center", gap: 8, width: "100%",
                padding: "8px 12px", background: "transparent", border: "none",
                color: NODE_COLORS.text, fontSize: 9, cursor: "pointer",
                fontFamily: '"Press Start 2P", monospace', textAlign: "left",
              }}
              onMouseEnter={(e) => { (e.target as HTMLElement).style.background = NODE_COLORS.bgHover; }}
              onMouseLeave={(e) => { (e.target as HTMLElement).style.background = "transparent"; }}
            >
              <span>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const toolbarBtnStyle: React.CSSProperties = {
  background: "transparent",
  border: `1px solid ${NODE_COLORS.border}`,
  borderRadius: 3,
  color: NODE_COLORS.text,
  fontSize: 9,
  padding: "4px 10px",
  cursor: "pointer",
  fontFamily: '"Press Start 2P", monospace',
  whiteSpace: "nowrap",
};
```

- [ ] **Step 2: Verify build**

Run: `npm run build -w client 2>&1 | tail -5`
Expected: Build succeeds (may have warnings but no errors).

- [ ] **Step 3: Commit**

```bash
git add client/src/components/workflow/WorkflowEditor.tsx
git commit -m "feat: add WorkflowEditor with React Flow canvas, toolbar, and dual mode"
```

---

### Task 14: Integrate Editor into WorkflowPanel

**Files:**
- Modify: `client/src/components/WorkflowPanel.tsx`

- [ ] **Step 1: Add editor state and navigation**

At the top of `WorkflowPanel.tsx`, add an import and state for the editor view:

```tsx
import { WorkflowEditor } from "./workflow/WorkflowEditor";
```

Add state near the existing tab state:

```typescript
const [editorFile, setEditorFile] = useState<string | null>(null);
const [showEditor, setShowEditor] = useState(false);
```

- [ ] **Step 2: Wrap the panel to show editor when active**

At the top of the component's return JSX, add:

```tsx
if (showEditor) {
  return (
    <WorkflowEditor
      filename={editorFile || undefined}
      onClose={() => { setShowEditor(false); setEditorFile(null); }}
    />
  );
}
```

- [ ] **Step 3: Add "Crear" button in the Disponibles tab header**

Find the Disponibles tab content and add a create button:

```tsx
<button
  onClick={() => { setEditorFile(null); setShowEditor(true); }}
  style={{
    background: "#2e6b4a",
    color: "#fff",
    border: "none",
    borderRadius: 3,
    padding: "4px 10px",
    fontSize: 9,
    cursor: "pointer",
    fontFamily: '"Press Start 2P", monospace',
  }}
>
  + CREAR
</button>
```

- [ ] **Step 4: Make workflow cards clickable to open editor**

In the Disponibles tab where workflows are listed, add an "Editar" button to each workflow card:

```tsx
<button
  onClick={() => { setEditorFile(wf.filename); setShowEditor(true); }}
  style={{
    background: "transparent",
    border: `1px solid ${borderColor}`,
    color: textColor,
    fontSize: 8,
    padding: "2px 8px",
    borderRadius: 2,
    cursor: "pointer",
    fontFamily: '"Press Start 2P", monospace',
  }}
>
  EDITAR
</button>
```

Where `borderColor` and `textColor` match the existing card style.

- [ ] **Step 5: Test manually**

1. Open Workflows tab
2. Should see "CREAR" button — click it → canvas editor opens
3. Add nodes, connect them, type in fields
4. Click "Guardar" → saves YAML
5. Click "← Volver" → returns to workflow list
6. Click "EDITAR" on existing workflow → opens it in editor
7. Click "YAML" → side panel shows YAML

- [ ] **Step 6: Commit**

```bash
git add client/src/components/WorkflowPanel.tsx
git commit -m "feat: integrate WorkflowEditor into WorkflowPanel with create/edit"
```

---

### Task 15: Handle workflow:step-data in WebSocket Client

**Files:**
- Modify: `client/src/ws-client.ts`
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add step-data handler in ws-client.ts**

Find where `workflow:step-completed` is handled in `ws-client.ts`. Add a handler for the new event nearby:

```typescript
case "workflow:step-data": {
  const { executionId, stepId, data: stepData } = event;
  // Emit custom event for WorkflowEditor to pick up
  window.dispatchEvent(new CustomEvent("workflow:step-data", {
    detail: { executionId, stepId, data: stepData },
  }));
  break;
}
```

- [ ] **Step 2: Add execution status tracking in store.ts**

Add to the Zustand store's workflow slice:

```typescript
workflowStepData: Record<string, Record<string, Record<string, string>>>;  // executionId -> stepId -> data
setWorkflowStepData: (executionId: string, stepId: string, data: Record<string, string>) => void;
```

With implementation:
```typescript
workflowStepData: {},
setWorkflowStepData: (executionId, stepId, data) => set((s) => ({
  workflowStepData: {
    ...s.workflowStepData,
    [executionId]: {
      ...(s.workflowStepData[executionId] || {}),
      [stepId]: data,
    },
  },
})),
```

- [ ] **Step 3: Build all packages**

Run: `npm run build`
Expected: Full build succeeds.

- [ ] **Step 4: Commit**

```bash
git add client/src/ws-client.ts client/src/store.ts
git commit -m "feat: handle workflow:step-data events in client"
```

---

### Task 16: Execution Mode — Live Status Updates

**Files:**
- Modify: `client/src/components/workflow/WorkflowEditor.tsx`

- [ ] **Step 1: Add execution event listeners**

Inside the `WorkflowEditor` component, add a `useEffect` that listens for WebSocket workflow events and updates node status:

```typescript
// Listen for execution events (from WS via custom events)
useEffect(() => {
  if (!isExecutionMode) return;

  const onStepStarted = (e: Event) => {
    const { stepId } = (e as CustomEvent).detail;
    setNodes(nds => nds.map(n =>
      n.id === stepId ? { ...n, data: { ...n.data, status: "running" } } : n
    ));
  };

  const onStepCompleted = (e: Event) => {
    const { stepId, status } = (e as CustomEvent).detail;
    setNodes(nds => nds.map(n =>
      n.id === stepId ? { ...n, data: { ...n.data, status: status || "completed" } } : n
    ));
    // Update edge colors for completed connections
    setEdges(eds => eds.map(e =>
      e.source === stepId ? { ...e, data: { ...e.data, completed: true } } : e
    ));
  };

  const onStepData = (e: Event) => {
    const { stepId, data: stepData } = (e as CustomEvent).detail;
    setNodes(nds => nds.map(n =>
      n.id === stepId ? { ...n, data: { ...n.data, outputData: stepData } } : n
    ));
  };

  const onGateWaiting = (e: Event) => {
    const { stepId } = (e as CustomEvent).detail;
    setNodes(nds => nds.map(n =>
      n.id === stepId ? { ...n, data: { ...n.data, status: "gate-waiting" } } : n
    ));
  };

  const onWorkflowCompleted = () => {
    setSaveMsg("Workflow completado");
    setTimeout(() => setSaveMsg(""), 3000);
  };

  const onWorkflowFailed = (e: Event) => {
    const { stepId } = (e as CustomEvent).detail;
    setNodes(nds => nds.map(n =>
      n.id === stepId ? { ...n, data: { ...n.data, status: "failed" } } : n
    ));
    setSaveMsg("Workflow falló");
  };

  window.addEventListener("workflow:step-started", onStepStarted);
  window.addEventListener("workflow:step-completed", onStepCompleted);
  window.addEventListener("workflow:step-data", onStepData);
  window.addEventListener("workflow:gate-waiting", onGateWaiting);
  window.addEventListener("workflow:completed", onWorkflowCompleted);
  window.addEventListener("workflow:failed", onWorkflowFailed);

  return () => {
    window.removeEventListener("workflow:step-started", onStepStarted);
    window.removeEventListener("workflow:step-completed", onStepCompleted);
    window.removeEventListener("workflow:step-data", onStepData);
    window.removeEventListener("workflow:gate-waiting", onGateWaiting);
    window.removeEventListener("workflow:completed", onWorkflowCompleted);
    window.removeEventListener("workflow:failed", onWorkflowFailed);
  };
}, [isExecutionMode, setNodes, setEdges]);
```

- [ ] **Step 2: Add CustomEvent dispatches to existing ws-client handlers**

In `ws-client.ts`, find the existing handlers for `workflow:step-started`, `workflow:step-completed`, `workflow:gate-waiting`, `workflow:completed`, and `workflow:failed`. **Do NOT replace them** — they already update the store's `activeWorkflows`. Instead, add a `window.dispatchEvent` call **inside each existing handler**, after the existing logic:

```typescript
// Example: in the existing workflow:step-started handler, AFTER the existing code:
window.dispatchEvent(new CustomEvent("workflow:step-started", { detail: event }));

// Same pattern for step-completed, gate-waiting, completed, failed
```

Also add the new `workflow:step-data` case (this one is truly new, not modifying existing):
```typescript
case "workflow:step-data": {
  window.dispatchEvent(new CustomEvent("workflow:step-data", { detail: event }));
  break;
}
```

**Important:** Keep ALL existing handler logic intact. The CustomEvent dispatch is an addition, not a replacement.

- [ ] **Step 3: Test manually**

1. Create a simple workflow with 2 steps
2. Save and Execute
3. Nodes should transition: pending (brown) → running (cyan pulse) → completed (green)
4. If a gate exists, it shows approval buttons when waiting

- [ ] **Step 4: Commit**

```bash
git add client/src/components/workflow/WorkflowEditor.tsx client/src/ws-client.ts
git commit -m "feat: live execution status updates in workflow editor canvas"
```

---

### Task 17: Final Build and Verification

- [ ] **Step 1: Build shared**

Run: `npm run build -w shared`
Expected: No errors.

- [ ] **Step 2: Build server**

Run: `npm run build -w server`
Expected: No errors.

- [ ] **Step 3: Build client**

Run: `npm run build -w client`
Expected: No errors.

- [ ] **Step 4: Run all tests**

Run: `npm test -w server -- --run`
Expected: All existing tests pass.

- [ ] **Step 5: Manual integration test**

1. Start app: `npm run dev`
2. Connect a project
3. Go to Workflows → Crear → build a 3-step workflow → Save → Execute
4. Verify YAML file created in connected project's `.claude/oficina/workflows/`
5. Verify execution mode shows live status
6. Open YAML panel → edit → verify canvas updates

- [ ] **Step 6: Final commit**

```bash
git add -A
git commit -m "feat: visual workflow editor with React Flow — complete integration"
```

---

## Known Limitations (Deferred from Spec)

These spec requirements are intentionally deferred to a future iteration:

- **YAML syntax highlighting** (Spec 2.7): The YAML panel uses a plain textarea. A future enhancement could add CodeMirror or Monaco for syntax highlighting and variable highlighting for `{{...}}`.
- **Edge name-match dropdown** (Spec 2.5): When connecting nodes with different port names, the spec calls for a dropdown to confirm mapping. Currently connections just create edges without mapping UI.
- **Elapsed time in execution mode** (Spec 2.6): The execution toolbar shows workflow name and cancel but no elapsed time counter.
- **Cancelar button in execution mode** (Spec 2.6): Add a cancel button calling `POST /api/workflows/:executionId/cancel`.
