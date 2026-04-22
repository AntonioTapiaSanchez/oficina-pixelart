# Oficina Completa — Design Spec

**Date:** 2026-03-19
**Status:** Approved
**Approach:** B — Oficina Modular (engine inside server process)

## Vision

Transform oficina-pixelart from a visual agent dashboard into a complete development control center. The office works for you — you only validate and direct. Everything happens from here, no need to leave the app.

## Core Principles

1. **Project-local configuration** — all project-specific data lives in `.claude/oficina/` inside the connected project, not in the base app
2. **Full stack per feature** — every feature ships engine + API + WebSocket events + UI. If it has no face, it doesn't exist
3. **Supervised learning** — agents propose what they learned, user approves. Nothing saved automatically
4. **Hybrid workflow creation** — visual, conversational, or declarative. Always persisted as YAML for reuse

## Four Pillars

### Pilar 1: Automated Workflows

Agent pipelines with quality gates, variable interpolation, and execution history.

### Pilar 2: Project Memory

Per-project knowledge base that agents read and propose additions to, with user approval.

### Pilar 3: Complete Control Center

Git, tests, builds, diffs, approvals — all from the UI with real-time output.

### Pilar 4: Multi-Project Management

Dashboard of all connected projects, each with its own office, switchable from the UI.

---

## 1. Project Structure: `.claude/oficina/`

Every connected project gets this structure managed by the engine:

```
.claude/oficina/
  config.json                    # (existing) floors, agent profiles
  status.json                    # (existing) daily state, run records

  memory/
    project.md                   # Global project memory
                                 # (tech stack, deploy target, general conventions)
    decisions.md                 # Architectural decisions
                                 # ("chose PostgreSQL over MongoDB because X")
    preferences.md               # User style preferences
                                 # ("no semicolons", "explicit types always")
    agents/
      {agent-id}.md              # Per-agent memory
                                 # (what this specific agent learned about this project)

  workflows/
    {workflow-name}.yml          # Declarative pipeline definitions
    _history/
      {date}-{workflow}-{id}.json  # Execution logs

  rules/
    coding-style.yml             # Code style rules
    git-conventions.yml          # Git conventions
    testing.yml                  # Testing rules
```

### File format rationale

| Format | Used for | Why |
|--------|----------|-----|
| Markdown | Memory files | Human-readable, agents understand it natively |
| YAML | Workflows, rules | Declarative, easy to edit by hand or generate |
| JSON | Config, status, history | Mutable state, programmatic read/write |

---

## 2. Workflow Engine

### 2.1 Workflow Definition Format

```yaml
name: "Analizar e Implementar"
description: "Full pipeline: analysis → tests → implementation → review"
trigger: manual  # manual | on-commit | on-file-change | scheduled

steps:
  - id: analyze
    agent: flow-analyzer
    prompt: "Analyze module {{target}} and generate a structure report"
    timeout: 5m
    output: analysis_report

  - id: generate-tests
    agent: test-generator
    prompt: "Based on this analysis, generate tests: {{analysis_report}}"
    depends_on: [analyze]
    gate:
      type: approval
      message: "Do you approve the generated tests?"
    output: test_files

  - id: implement
    agent: fiado-creation
    prompt: "Implement changes to pass these tests: {{test_files}}"
    depends_on: [generate-tests]
    gate:
      type: test-pass
      command: "npm test"
    output: implementation

  - id: review
    agent: flow-analyzer
    prompt: "Review this implementation: {{implementation}}"
    depends_on: [implement]
    gate:
      type: approval
      message: "Approve review and commit?"

  - id: commit
    action: git-commit
    message: "feat: {{target}} implemented via workflow"
    depends_on: [review]

variables:
  target: ""

on_failure:
  strategy: pause  # pause | retry-step | abort
  notify: true
```

### 2.2 Key Concepts

- **`depends_on`** — defines the execution DAG. Steps without dependencies can run in parallel
- **`gate`** — quality gate between steps:
  - `approval` — blocks until user approves in the UI (timeout: 24h, then pauses workflow)
  - `test-pass` — runs a command, continues only on exit code 0
  - `auto` — passes directly to next step
- **`output`** — captures the final `result` text from the SDK query, truncated to 4000 characters. For action steps, output is the command stdout. If the agent produces structured output (JSON block), the engine extracts it
- **`action`** — built-in steps without an agent (git-commit, git-branch, run-command)
- **`on_failure`** — what to do when a step fails (pause for user decision, retry, or abort)
- **`trigger`** — how the workflow starts:
  - `manual` — launched from UI or CLI
  - `on-commit` — triggered by Chokidar watcher detecting new commits in `.git/refs/heads/`
  - `on-file-change` — triggered by Chokidar watcher, requires `patterns` field (glob array, e.g. `["src/**/*.ts"]`)
  - `scheduled` — cron syntax (e.g. `"0 9 * * *"`), runs in server process via `node-cron`
- **`variables`** — parameters requested at launch or passed programmatically

### 2.3 Execution Model

The workflow runner is a state machine per workflow execution:

```
idle → running → [step-running → gate-waiting → step-completed]* → completed
                                                                  → failed
                                                                  → paused
                                                                  → cancelled
```

Each step transitions through: `pending → running → gate → completed | failed`

Additional states:
- **`paused`** — workflow stopped at a failure or gate timeout. Can be resumed from the UI
- **`cancelled`** — user explicitly cancelled the workflow. Terminal state
- **`gate-timeout`** — approval gates timeout after 24 hours, transitioning workflow to `paused`

**Persistence:** Running workflow state is persisted to `_history/` on every state transition, enabling recovery after server restart. On startup, the engine checks for workflows in `running` or `paused` state and offers to resume them.

Execution history is saved to `.claude/oficina/workflows/_history/` as JSON with full step results, timestamps, costs, and gate decisions.

---

## 3. Memory Manager

### 3.1 Memory Structure

**Global memory** (injected to ALL agents):
- `project.md` — tech stack, deployment, general conventions
- `decisions.md` — architectural decisions with rationale
- `preferences.md` — user coding style and preferences

**Agent memory** (injected only to the specific agent):
- `agents/{agent-id}.md` — what this agent learned about working in this project

### 3.2 Memory Injection

When the engine launches an agent, it builds `systemPrompt.append` with:

```
## Project Memory
{project.md content}

## Architectural Decisions
{decisions.md content}

## User Preferences
{preferences.md content}

## Your Memory ({agentId})
{agents/{agentId}.md content}
```

### 3.3 Learning Flow (Supervised)

1. Agent session ends (done or failed)
2. Engine takes conversation history and current memory files
3. Runs extraction prompt asynchronously (does not block the "done" state) using `claude-haiku` to minimize cost. Budget cap: $0.01 per extraction. Silent failure — if extraction fails or is rate-limited, the session still completes normally. Prompt: "What did you learn that isn't already in the existing memory?"
4. Classifies each finding: project context → `project.md`, user preference → `preferences.md`, architectural decision → `decisions.md`, agent-specific → `agents/{id}.md`
5. Deduplicates against existing memory
6. Stores proposals in a pending queue
7. UI notification: "{agent-name} learned 3 new things"
8. User clicks → sees LearningReview panel with cards:
   - Text that would be saved
   - Destination file
   - Buttons: **Approve** / **Edit** / **Discard**
9. Can approve all at once or review one by one
10. Only approved entries are written to memory files

**If user ignores** — proposals stay in pending queue, reviewable anytime from Memory panel.

### 3.4 Memory Budget

Total injected memory is capped at 4000 tokens. If the combined memory exceeds the budget, the engine applies priority-based truncation:

1. **Agent-specific memory** — highest priority (most relevant to the task)
2. **User preferences** — second priority (affects code quality)
3. **Architectural decisions** — third priority
4. **Project context** — lowest priority (often derivable from code)

If a single file exceeds its allocation, the engine truncates from the oldest entries first.

### 3.5 Memory Concurrency

Memory proposals are queued in-memory on the server (single Node.js process, no race condition on the queue). Memory file writes are serialized through memory-manager using the same `withLock()` pattern already used in `office-config.ts`. If two agents propose conflicting entries, both go to the pending queue — the user resolves conflicts during review.

---

## 4. Complete Control Center (UI)

### 4.1 Git Complete

**Existing:** status, diff, commit, revert

**New:**
- Branch management: create, switch, merge
- Commit history: scrollable log with message, author, date
- Stash: save/pop work in progress
- Cherry-pick: apply specific commits

**Component:** `BranchManager.tsx`, `CommitHistory.tsx` (extend existing `GitPanel.tsx`)

### 4.2 Tests & Build

- Panel showing real-time output of `npm test` / `npm run build`
- Run tests for a specific file from the UI
- Persistent indicator in StatusBar: build passing/failing
- Workflow quality gates use this same infrastructure

**Components:** `BuildPanel.tsx`, `TestRunner.tsx`

### 4.3 Improved Diffs

- Inline diff within agent chat (when agent modifies a file, see before/after right there)
- Per-file approval: "accept this change" / "reject and ask agent to redo"

**Component:** `InlineDiff.tsx` (replaces/extends existing `DiffView.tsx`)

### 4.4 Workflow Panel

- List available workflows for the project
- Execute a workflow (prompts for variables, shows visual pipeline)
- Step-by-step progress with state indicators
- Approval gates appear as blocking cards (same pattern as permission cards)
- Execution history browser

**Components:** `WorkflowPanel.tsx`, `WorkflowRunner.tsx`

### 4.5 Memory Panel

- View/edit all project memory organized by file
- Pending learnings queue
- Search across all memory
- Toggle to enable/disable learning extraction per agent

**Components:** `MemoryPanel.tsx`, `LearningReview.tsx`

### 4.6 Multi-Project Dashboard

- Initial view showing all connected projects with their state
- Each project shows: active agents, last workflow, build status, cost today
- Click to enter a project's office
- Multiple offices can be open in browser tabs (each with its own WebSocket connection)

**Component:** `ProjectDashboard.tsx`

---

## 5. Server Engine Architecture

```
server/src/engine/
  index.ts                 # Public API exports

  # Workflows
  workflow-runner.ts       # Pipeline state machine
  workflow-parser.ts       # YAML parsing, schema validation, variable resolution
  step-executor.ts         # Executes a step (agent via agent-process or built-in action)
  gate-evaluator.ts        # Evaluates quality gates (approval, test-pass, auto)
  variable-resolver.ts     # Resolves {{template}} variables with previous outputs

  # Memory
  memory-manager.ts        # CRUD for .md files in .claude/oficina/memory/
  learning-extractor.ts    # Post-session knowledge extraction (proposes, doesn't write)
  memory-injector.ts       # Builds memory block for systemPrompt injection

  # Quality & Build
  command-runner.ts        # Executes whitelisted commands only (see 5.3)
  build-monitor.ts         # Maintains build/test state, notifies on changes

  # Multi-project
  project-registry.ts      # Registry of known projects with state summaries
```

### 5.3 Command Runner Security

`command-runner.ts` operates on a whitelist-only basis. No arbitrary shell commands are accepted.

**Default whitelist:**
- `npm test`, `npm run test`, `npm run test -- {file}`
- `npm run build`
- `npm run lint`, `npm run lint -- --fix`
- `npx vitest`, `npx vitest run {file}`
- `npx tsc --noEmit`

**Custom commands:** Projects can extend the whitelist in `.claude/oficina/config.json` under a `allowedCommands` array. Each entry is a string prefix that must match the beginning of the command.

The `runCommand` MCP tool accepts a command key from the whitelist, not raw shell strings. This prevents command injection from agents running with `bypassPermissions`.

### 5.4 Multi-Project State Architecture

The current server holds a single `ProjectState` singleton in `state.ts`. For multi-project support:

**Approach:** Project-keyed state map replacing the singleton.

- `state.ts` changes from `let current: ProjectState | null` to `Map<string, ProjectState>` keyed by project path
- Each project has its own watcher, agent sessions, and engine instance
- WebSocket connections are tagged with a `projectPath` on connect (sent as query param: `ws://host:4800/ws?project=/path/to/project`)
- `broadcast()` becomes `broadcastTo(projectPath, event)` — only sends to clients subscribed to that project
- `agent-process.ts` session map is already keyed by `agentId` which includes project context — no fundamental change needed
- The `/api/connect` route no longer clears state; it adds a project to the map (or returns existing)
- A `/api/disconnect` route removes a project from the map and cleans up its watcher

**Browser tabs:** Each tab connects with a different `?project=` param, receiving only events for that project. The `ProjectDashboard` view connects without a project param and receives summary events from all projects.

### 5.5 Config Versioning

`config.json` includes a `version` field (starting at `2` — version `1` is the current format without the field). On startup, the engine checks the version and runs migrations if needed. Migrations are sequential functions in `engine/migrations/`.

### 5.1 New API Routes

```
# Workflows
GET    /api/workflows                → list workflows for connected project
POST   /api/workflows/run           → execute a workflow (with variables)
POST   /api/workflows/gate/:id      → respond to a gate (approve/reject)
GET    /api/workflows/active        → currently running workflows
GET    /api/workflows/history       → past execution history

# Memory
GET    /api/memory                  → all project memory (file list + contents)
GET    /api/memory/:file            → specific memory file content
PUT    /api/memory/:file            → edit a memory file
GET    /api/memory/pending          → pending learning proposals
POST   /api/memory/pending/:id      → approve/edit/discard a learning proposal

# Build & Tests
POST   /api/run/test                → run tests (optionally for a specific file)
POST   /api/run/build               → run build
GET    /api/run/status              → current build/test state

# Git Extended
GET    /api/git/branches            → list branches
POST   /api/git/branch              → create/switch branch
POST   /api/git/merge               → merge branches
GET    /api/git/log                 → commit history
POST   /api/git/stash               → stash/pop

# Multi-Project
GET    /api/projects                → all registered projects with state
GET    /api/projects/:id/summary    → quick summary for a project
```

### 5.2 New WebSocket Events

```
# Workflows
workflow:started              → pipeline started
workflow:step-started         → step is executing
workflow:step-completed       → step finished
workflow:gate-waiting         → waiting for user approval
workflow:completed            → pipeline finished successfully
workflow:failed               → pipeline failed

# Memory
memory:learning-ready         → pending learnings available for review
memory:updated                → memory file was updated

# Build & Tests
build:status                  → build pass/fail status changed
test:output                   → real-time test output line
test:result                   → final test result
```

---

## 6. Integration with Existing Code

### 6.1 agent-process.ts

The engine's `step-executor.ts` calls the existing `launchAgent()` function. No changes to agent-process needed — the engine is a consumer, not a replacement.

Memory injection happens by extending the `systemPrompt.append` that agent-process already supports.

### 6.2 routes.ts

New routes are added alongside existing ones. Existing routes remain unchanged. The new routes delegate to engine modules.

### 6.3 ws-client.ts (client)

New WebSocket event handlers are added for workflow, memory, and build events. Existing handlers remain unchanged.

### 6.4 store.ts

New Zustand slices for:
- `workflows` — active workflows, history, gate states
- `memory` — memory contents, pending learnings
- `build` — build/test status, output buffer
- `projects` — multi-project registry

### 6.5 MCP Tools

Extend `mcp-tools.ts` with:
- `getProjectMemory()` — agents can read project memory
- `proposeMemory()` — agents can propose memory entries (goes to pending queue)
- `getWorkflowStatus()` — agents can check if a workflow is running
- `runCommand()` — agents can trigger test/build runs

---

## 7. End-to-End Flow Example

1. Open app → **ProjectDashboard** shows all projects with status
2. Enter a project → pixel-art office with idle agents
3. Select workflow "Analyze & Implement" → prompted for `target: "auth module"`
4. Pipeline starts → **WorkflowRunner** shows step progress
5. `flow-analyzer` works → sprite moves to its floor, chat visible in AgentTab
6. Step completes → approval gate appears with analysis summary
7. User approves → `test-generator` starts, generates tests
8. Gate: `test-pass` → runs `npm test` automatically → output streams in **BuildPanel**
9. Tests pass → `fiado-creation` implements changes
10. Gate: `approval` → **InlineDiff** shows changes per file, user approves each
11. Auto-commit → done
12. Notification: "flow-analyzer learned 2 new things" → user reviews in **LearningReview**, approves 1, discards 1
13. Memory updated → next time flow-analyzer runs, it knows what it learned
