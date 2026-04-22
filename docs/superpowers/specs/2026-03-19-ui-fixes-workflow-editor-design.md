# UI Fixes + Visual Workflow Editor — Design Spec

## Goal

Fix 4 UX issues (project management, branches, commit history, typography) and build a visual workflow editor using React Flow with custom pixel-art nodes, enabling users to create, edit, and monitor agent workflows through a drag-and-drop canvas.

## Scope

Two independent subsystems delivered together:

1. **Quick Fixes** — Small UX improvements to existing panels
2. **Visual Workflow Editor** — React Flow-based canvas for workflow CRUD and execution monitoring

---

## 1. Quick Fixes

### 1.1 Add Project Button

**Problem:** ProjectDashboard only lists discovered projects. No way to add a new one.

**Solution:** Add a "+" card at the end of the project grid. On click, shows an input field where the user pastes/types a project directory path. Submits to `POST /api/connect` and refreshes the list.

**UI:** The "+" card matches the existing project card styling — same size, dashed border, centered "+" icon with label "Agregar proyecto".

### 1.2 Branch List Fix

**Problem:** BranchManager shows `●`/`○` symbols but branch names are hard to read and there are no visible actions.

**Solution:** Replace the current list with full-width rows:
- Each row: branch name (full, not truncated), "actual" badge on current branch
- Actions visible on hover: Checkout, Merge into current, Delete
- Current branch row is highlighted with a subtle background
- Stash section below with push/pop buttons

### 1.3 Commit History with Diffs

**Problem:** CommitHistory only shows commit hash + truncated message. No way to see what changed.

**Solution:**
- Each commit row shows: hash, full message, author, date
- Click to expand → shows list of files changed with status (M/A/D)
- Click a file → shows inline diff (additions in green, deletions in red)
- New server endpoint: `GET /api/git/diff/:hash` — response shape:
```typescript
{
  hash: string;
  files: Array<{
    filename: string;
    status: 'M' | 'A' | 'D' | 'R';  // Modified, Added, Deleted, Renamed
    additions: number;
    deletions: number;
    hunks: Array<{
      header: string;       // e.g., "@@ -10,5 +10,7 @@"
      lines: Array<{
        type: 'add' | 'del' | 'context';
        content: string;
      }>;
    }>;
  }>;
}
```
- Implementation: `git diff-tree -p <hash>` parsed into structured format using `execFileSync` (hash sanitized via `/^[a-f0-9]{4,40}$/`)

**Branch delete:** Extend existing `POST /api/git/branch` to accept `action: "delete"` alongside existing `create`/`checkout` actions. Uses `git branch -d <name>` (safe delete, not force). Branch name sanitized via `/^[a-zA-Z0-9_\-\/\.]+$/`.

### 1.4 Typography and Contrast

**Problem:** Text too small, some colors lost against dark background.

**Solution:**
- Base font size: 13px → 14px
- Primary text color: `#e8dcc8` (warm light, high contrast on dark bg)
- Secondary text color: `#b8a88a` (muted but readable)
- Labels and badges: semi-transparent background (`rgba(0,0,0,0.3)`) for legibility
- Monospace font for code/hashes: `"JetBrains Mono", "Fira Code", monospace`
- Apply via CSS variables defined in `index.css` root. Existing inline styles in components will be migrated to use these variables where they override the same properties. Components that already work fine keep their inline styles.

---

## 2. Visual Workflow Editor

### 2.0 Shared Type Extensions

The following types in `shared/src/workflow-types.ts` must be extended:

```typescript
// New: Data port definition for nodes
export interface DataPort {
  name: string;
  description?: string;
}

// Extended StepDef — add inputs/outputs
export interface StepDef {
  // ... existing fields ...
  inputs?: DataPort[];     // Named data this step consumes
  outputs?: DataPort[];    // Named data this step produces (port definitions for editor)
  // Note: existing `output?: string` field is for execution result text — kept for backward compat.
  // `outputs` (plural, DataPort[]) defines the port schema for the visual editor.
  // During execution, `outputData` on StepExecution holds the actual values.
  _meta?: {                // Visual editor metadata
    position?: { x: number; y: number };
    nodeType?: 'agent' | 'action' | 'gate' | 'data';
  };
}

// Extended WorkflowDef — add editor metadata
export interface WorkflowDef {
  // ... existing fields ...
  _meta?: {
    editorVersion?: number;  // Schema version for forward compat
  };
}

// Extended WorkflowSummary — add raw content
export interface WorkflowSummary {
  // ... existing fields ...
  content?: string;  // Optional: raw YAML content (only sent when requested)
}

// Extended StepExecution — add output data
export interface StepExecution {
  // ... existing fields ...
  outputData?: Record<string, string>;  // Named outputs from execution
}
```

**YAML example with new fields:**
```yaml
name: "E2E Recharge Test"
description: "Tests the full recharge flow on emulator"
trigger: manual
variables:
  phone: ""
  country: ""
_meta:
  editorVersion: 1
steps:
  - id: login
    agent: e2e-runner
    prompt: "Login with test credentials and navigate to home"
    outputs:
      - name: sessionToken
        description: "Auth token from login"
    _meta:
      position: { x: 0, y: 0 }
      nodeType: agent

  - id: select-country
    agent: e2e-runner
    prompt: "Select country {{country}} for the recharge"
    depends_on: [login]
    inputs:
      - name: country
    outputs:
      - name: selectedOperators
        description: "Available operators for the country"
    _meta:
      position: { x: 300, y: 0 }
      nodeType: agent

  - id: review-gate
    gate:
      type: approval
      message: "Review the selected country and operators before continuing"
    depends_on: [select-country]
    _meta:
      position: { x: 600, y: 0 }
      nodeType: gate
```

**Agent output extraction:** When a step with `outputs` completes, the engine appends to the agent prompt: `"Structure your response as JSON with these fields: {outputNames}. Wrap the JSON in \`\`\`json blocks."` The engine extracts the JSON from the response. If the agent produces unstructured text, the entire response is stored as a single `result` output field. This graceful fallback ensures workflows never break due to agent output format.

### 2.1 Architecture

```
Project Base (oficina-pixelart)          Connected Project
├── WorkflowEditor component              ├── .claude/oficina/workflows/
│   ├── React Flow canvas                 │   ├── feature-flow.yaml
│   ├── Custom node types                 │   ├── e2e-test.yaml
│   ├── Toolbar                           │   └── review-deploy.yaml
│   └── YAML ↔ Visual converter           │
├── Server routes                         │
│   ├── GET  /api/workflows               │
│   ├── POST /api/workflows/save          │
│   ├── POST /api/workflows/run           │
│   └── WS events for execution           │
└── Workflow engine (existing)            └──
```

The project base provides the **editor UI and execution engine**. Workflows are YAML files stored in the **connected project's** `.claude/oficina/workflows/` directory.

### 2.2 React Flow Canvas

**Dependencies:** `@xyflow/react` (React Flow v12)

**Canvas properties:**
- Dark background with subtle dot grid (#1a1a2e bg, #2a2a3e dots)
- Snap to grid (20px)
- Minimap in bottom-right corner (pixel-art styled)
- Zoom controls
- Pan with middle mouse / scroll
- Default layout: left-to-right (horizontal)

**Floating toolbar:**
- "Agregar Step" → dropdown: Agent Step, Action Step, Gate, Data
- "Guardar" → serializes to YAML, saves via API
- "Ejecutar" → starts workflow execution, switches to execution mode
- "YAML" toggle → split view showing raw YAML alongside canvas

### 2.3 Custom Node Types

All nodes share: pixel-art border style, monospace font, dark card background (`#1e1e2e`), rounded corners 4px.

#### AgentStep Node
```
┌─────────────────────────┐
│ 🤖 Analizar módulo      │  ← title (editable)
│─────────────────────────│
│ Agente: [flow-analyzer▾]│  ← dropdown of available agents
│ Prompt:                  │
│ [Analiza {{modulo}}    ] │  ← textarea with variable highlighting
│─────────────────────────│
│ Inputs:  modulo, path    │  ← connection handles (left side)
│ Outputs: analysis, files │  ← connection handles (right side)
└─────────────────────────┘
```

#### ActionStep Node
```
┌─────────────────────────┐
│ ⚡ Run Tests             │  ← title
│─────────────────────────│
│ Acción: [run-command  ▾] │  ← dropdown: run-command, git-commit, git-branch
│ Comando:                 │
│ [npm test -- {{path}}  ] │  ← command input
│─────────────────────────│
│ Inputs:  path            │
│ Outputs: exitCode, stdout│
└─────────────────────────┘
```

#### GateNode
```
┌───────────────────┐
│ 🚦 Revisión       │  ← title
│───────────────────│
│ Tipo: [approval ▾]│  ← dropdown: approval, test-pass, auto
│ Mensaje:           │
│ [¿Aprobar tests?]│  ← shown to user during execution
└───────────────────┘
```

#### DataNode
```
┌─────────────────────────┐
│ 📦 Datos iniciales       │  ← title
│─────────────────────────│
│ modulo:  [auth         ] │  ← key-value pairs (editable)
│ env:     [staging      ] │
│ + Agregar campo          │
│─────────────────────────│
│ Outputs: modulo, env     │  ← auto-generated from fields
└─────────────────────────┘
```

### 2.4 Connections (Edges)

- **Default edge style:** Animated dashed line, color `#53d8fb` (cyan)
- **Connection logic:** Drag from output handle → drop on input handle
- **Validation:** Cannot create cycles (DAG enforced via React Flow's `isValidConnection` callback — runs DFS from target to check if source is reachable). Server also validates on save as a second layer. Show red flash + tooltip if user tries
- **Labels:** Edge shows the data variable name being passed (e.g., "analysis")
- **Edge types:** Smooth step (right angles) for clean look

### 2.5 Data Flow

Each node declares:
- **inputs**: Named data it expects (displayed as left-side handles)
- **outputs**: Named data it produces (displayed as right-side handles)

When connecting:
1. User drags from output handle to input handle
2. If names match, auto-maps (e.g., `analysis` → `analysis`)
3. If names differ, shows small dropdown to confirm mapping
4. Variables become available in prompt templates as `{{stepId.outputName}}`

Agent output extraction is defined in Section 2.0 (shared type extensions).

### 2.6 Dual Mode: Editor vs Execution

**Editor Mode (default):**
- Full drag & drop, editable fields
- Toolbar shows: Agregar Step, Guardar, Ejecutar, YAML

**Execution Mode (activated on "Ejecutar" or viewing active workflow):**
- Canvas is **read-only** (no drag, no edit)
- Nodes change color based on status:
  - Pending: `#8b7355` (muted brown)
  - Running: `#53d8fb` (cyan) + pulse animation
  - Completed: `#4a7a4a` (green)
  - Failed: `#8b3a3a` (red)
  - Gate waiting: `#b8860b` (gold) + approval buttons appear inside node
- Each node shows **real data** it processed (collapsed by default, click to expand)
- Edges change color when data flows through (cyan → green transition). Particle animation is a stretch goal — skip if complex to implement
- Top bar shows: workflow name, elapsed time, "Cancelar" button

**Transition:** Clicking "Ejecutar" saves first, then switches mode. Clicking "Volver a editar" exits execution mode.

### 2.7 YAML ↔ Visual Bidirectionality

**Visual → YAML:**
- `serializeToYaml(nodes, edges)` converts React Flow state to workflow YAML
- Node positions stored in YAML metadata (`_meta.position`) so canvas layout persists
- Standard workflow fields: name, trigger, steps with id/agent/prompt/dependsOn/gate/inputs/outputs

**YAML → Visual:**
- `parseToFlow(yamlContent)` converts YAML to React Flow nodes + edges
- If `_meta.position` exists, uses saved positions
- If not (hand-written YAML), auto-layouts using dagre algorithm (left-to-right)

**Raw YAML tab:**
- Toggle button shows split view: canvas left, YAML editor right
- Edits in YAML editor reflect on canvas in real-time (debounced 500ms)
- If YAML is invalid during editing, canvas freezes at last valid state and shows an inline error message below the YAML editor (line number + error description)
- Syntax highlighting for YAML with variable highlighting for `{{...}}`

### 2.8 Server API Changes

**New endpoint:**
```
POST /api/workflows/save
Body: { filename: string, content: string }
→ Filename validated: must match /^[a-zA-Z0-9_\-]+\.ya?ml$/ (no path traversal)
→ Writes YAML to .claude/oficina/workflows/{filename} in connected project
→ Validates DAG before saving
→ Returns { ok: true } or { error: "cycle detected between..." }
```

**Modified endpoints:**
- `GET /api/workflows` — add optional `?content=true` query param. When present, includes raw YAML in each summary's `content` field. Default (no param) returns summaries without content for backward compatibility. Requires extending `WorkflowSummary` type (see Section 2.0).
- `GET /api/workflows/file/:filename` — New: returns single workflow with full YAML content (prefixed with `/file/` to avoid route conflicts with existing `/active` and `/history` routes)
- `POST /api/workflows/run` — body uses `{ filename, variables }`. The editor's "Ejecutar" button collects variables from the DataNode's key-value pairs and passes them as the `variables` field.

**New WS events for execution mode:**
```typescript
{ type: 'workflow:step-data', executionId, stepId, data: Record<string, string> }
```
Sent when a step completes with its output data, so the canvas can display real data in nodes. The workflow runner emits this alongside the existing `workflow:step-started` and `workflow:step-completed` events — those carry status changes, `step-data` carries output data. Emitted via `broadcast()` (matching existing orchestrator pattern).

**Type update required:** Add `workflow:step-data` to the `WSEvent` union in `shared/src/types.ts`:
```typescript
| { type: "workflow:step-data"; executionId: string; stepId: string; data: Record<string, string> }
```

### 2.9 File Structure (new/modified)

```
client/src/
  components/
    workflow/
      WorkflowEditor.tsx       — Main canvas wrapper + toolbar + modes
      nodes/
        AgentStepNode.tsx       — Custom React Flow node for agent steps
        ActionStepNode.tsx      — Custom node for action steps
        GateNode.tsx            — Custom node for gates
        DataNode.tsx            — Custom node for initial data
      edges/
        AnimatedEdge.tsx        — Custom edge with data label + animation
      WorkflowYamlPanel.tsx     — Side panel with YAML editor
      workflowConverter.ts      — serializeToYaml / parseToFlow logic
      workflowStyles.ts         — Shared styles for pixel-art theming
    WorkflowPanel.tsx           — Modified: add "Crear" button, open editor

server/src/
  routes.ts                     — Add POST /api/workflows/save, expand GET /api/workflows
```

---

## 3. UX Principles

- **Spanish labels everywhere:** "Agregar step", "Guardar", "Ejecutar", "Cancelar", "Datos iniciales"
- **Tooltips on every action:** Brief explanation of what each node type / button does
- **Immediate feedback:** Save confirmation, validation errors inline, execution status real-time
- **Pixel-art consistency:** Dark backgrounds, monospace fonts, subtle borders, matching the existing app aesthetic
- **Progressive disclosure:** Simple view first (node title + type), details on click/expand

---

## 4. Dependencies

- `@xyflow/react` ^12.0.0 — React Flow v12 (canvas, nodes, edges, minimap, controls)
- `dagre` + `@types/dagre` — Auto-layout algorithm for YAML → visual conversion
- No other new dependencies

---

## 5. Out of Scope

- Non-manual triggers (on-commit, on-file-change, scheduled) — future work
- Workflow marketplace/sharing between projects
- AI-assisted workflow creation ("describe what you want and I generate the workflow")
- Version history for workflows
- Collaborative editing
