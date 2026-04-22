# Interactive Permissions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace CLI spawn with Claude Agent SDK so users can approve/deny tool permissions from the frontend chat UI.

**Architecture:** Server uses SDK `query()` with `canUseTool` callback. Permission requests become Promises stored in a map. Frontend receives them via WebSocket, shows interactive cards, and resolves via HTTP POST. Shared `permissions.ts` module handles state for both agent-process and CLI.

**Tech Stack:** `@anthropic-ai/claude-agent-sdk`, Express, WebSocket, React, Zustand

**Spec:** `docs/superpowers/specs/2026-03-18-interactive-permissions-design.md`

---

## File Structure

| Action | File | Responsibility |
|--------|------|---------------|
| Create | `server/src/permissions.ts` | Shared permission state, `canUseTool` factory, resolution |
| Modify | `server/src/agent-process.ts` | Replace spawn with SDK query |
| Modify | `server/src/cli.ts` | Replace spawn with SDK query |
| Modify | `server/src/routes.ts` | Add `POST /api/permit` endpoint |
| Modify | `shared/src/types.ts` | Add permission types |
| Modify | `client/src/store.ts` | Add `"permission"` to message role |
| Modify | `client/src/ws-client.ts` | Handle permission WS events |
| Create | `client/src/components/PermissionCard.tsx` | Permission card UI component |
| Modify | `client/src/components/AgentTab.tsx` | Render permission cards |
| Modify | `client/src/components/ChatPanel.tsx` | Render permission cards |

---

### Task 1: Install SDK dependency

**Files:**
- Modify: `server/package.json`

- [ ] **Step 1: Install the SDK**

```bash
npm install @anthropic-ai/claude-agent-sdk -w server
```

- [ ] **Step 2: Verify installation**

```bash
node -e "const sdk = await import('@anthropic-ai/claude-agent-sdk'); console.log('OK:', typeof sdk.query)"
```

Expected: `OK: function`

- [ ] **Step 3: Commit**

```bash
git add server/package.json package-lock.json
git commit -m "chore: install @anthropic-ai/claude-agent-sdk in server workspace"
```

---

### Task 2: Add shared permission types

**Files:**
- Modify: `shared/src/types.ts:1` (AgentState) and `:52-57` (WSEvent)
- Modify: `client/src/store.ts:11-16` (AgentMessage interface)

- [ ] **Step 1: Add permission types to shared/src/types.ts**

Add at the end of the file:

```typescript
// ─── Permission System ──────────────────────────────────

export type MessageRole = "user" | "assistant" | "system" | "tool" | "permission";

export interface PermissionRequestEvent {
  type: "agent-tab:permission_request" | "cli:permission_request";
  agentId: string;
  requestId: string;
  toolName: string;
  input: Record<string, unknown>;
}

export interface PermissionTimeoutEvent {
  type: "agent-tab:permission_timeout" | "cli:permission_timeout";
  agentId: string;
  requestId: string;
  toolName: string;
}

export interface PermissionResponse {
  requestId: string;
  decision: "allow" | "deny";
  toolName: string;
  allowAll: boolean;
}
```

- [ ] **Step 2: Update AgentMessage role in client/src/store.ts:11-16**

Change the `role` field in the `AgentMessage` interface:

```typescript
// Before (line 12)
role: "user" | "assistant" | "system" | "tool";

// After
role: "user" | "assistant" | "system" | "tool" | "permission";
```

- [ ] **Step 3: Build shared to verify**

```bash
npm run build -w shared
```

Expected: No errors.

- [ ] **Step 4: Commit**

```bash
git add shared/src/types.ts client/src/store.ts
git commit -m "feat: add permission system types to shared and store"
```

---

### Task 3: Create server/src/permissions.ts

**Files:**
- Create: `server/src/permissions.ts`

- [ ] **Step 1: Create the permissions module**

```typescript
// server/src/permissions.ts
import crypto from "crypto";
import { broadcast } from "./ws.js";

type PermissionResult =
  | { behavior: "allow"; updatedInput?: Record<string, unknown> }
  | { behavior: "deny"; message: string };

interface PendingPermission {
  resolve: (result: PermissionResult) => void;
  toolName: string;
  timer: ReturnType<typeof setTimeout>;
}

// Pending permission requests: Map<requestId, PendingPermission>
const pendingPermissions = new Map<string, PendingPermission>();

// Per-session "allow all" memory: Map<sessionKey, Set<toolName>>
const sessionAllowAll = new Map<string, Set<string>>();

const PERMISSION_TIMEOUT_MS = 60_000;

/** Initialize allow-all set for a session */
export function initSessionPermissions(sessionKey: string): void {
  sessionAllowAll.set(sessionKey, new Set());
}

/** Clean up session permission state */
export function cleanupSessionPermissions(sessionKey: string): void {
  sessionAllowAll.delete(sessionKey);
  // Clean any pending requests for this session
  for (const [reqId, pending] of pendingPermissions) {
    if (reqId.startsWith(sessionKey)) {
      clearTimeout(pending.timer);
      pending.resolve({ behavior: "deny", message: "Session ended" });
      pendingPermissions.delete(reqId);
    }
  }
}

/** Create a canUseTool callback for a session */
export function createCanUseTool(
  sessionKey: string,
  wsEventType: "agent-tab:permission_request" | "cli:permission_request"
) {
  return async (
    toolName: string,
    input: Record<string, unknown>,
    { signal }: { signal: AbortSignal }
  ): Promise<PermissionResult> => {
    // Check session "allow all" memory
    const allowed = sessionAllowAll.get(sessionKey);
    if (allowed?.has(toolName)) {
      return { behavior: "allow" };
    }

    const requestId = `${sessionKey}-perm-${crypto.randomUUID()}`;

    // Broadcast to frontend
    broadcast({
      type: wsEventType,
      agentId: sessionKey,
      requestId,
      toolName,
      input,
    });

    return new Promise<PermissionResult>((resolve) => {
      const timer = setTimeout(() => {
        pendingPermissions.delete(requestId);
        broadcast({
          type: wsEventType === "agent-tab:permission_request"
            ? "agent-tab:permission_timeout"
            : "cli:permission_timeout",
          agentId: sessionKey,
          requestId,
          toolName,
        });
        resolve({ behavior: "deny", message: "Permission timeout (60s)" });
      }, PERMISSION_TIMEOUT_MS);

      pendingPermissions.set(requestId, { resolve, toolName, timer });

      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        pendingPermissions.delete(requestId);
        resolve({ behavior: "deny", message: "Agent stopped" });
      }, { once: true });
    });
  };
}

/** Resolve a pending permission request (called from HTTP endpoint) */
export function resolvePermission(
  requestId: string,
  decision: "allow" | "deny",
  toolName: string,
  allowAll: boolean
): boolean {
  const pending = pendingPermissions.get(requestId);
  if (!pending) return false;

  clearTimeout(pending.timer);

  if (decision === "allow") {
    if (allowAll) {
      const sessionKey = requestId.split("-perm-")[0];
      sessionAllowAll.get(sessionKey)?.add(toolName);
    }
    pending.resolve({ behavior: "allow" });
  } else {
    pending.resolve({ behavior: "deny", message: "User denied permission" });
  }

  pendingPermissions.delete(requestId);
  return true;
}
```

- [ ] **Step 2: Verify it compiles**

```bash
npx tsc --noEmit -p server/tsconfig.json 2>&1 | head -20
```

Expected: No errors related to permissions.ts.

- [ ] **Step 3: Commit**

```bash
git add server/src/permissions.ts
git commit -m "feat: add shared permissions module with canUseTool factory"
```

---

### Task 4: Update agent-process.ts imports, interface, and launchAgent

**Files:**
- Modify: `server/src/agent-process.ts` (lines 1-16 imports/interface, lines 60-184 launchAgent)

- [ ] **Step 1: Update imports and AgentSession interface (lines 1-16)**

Replace the top of the file:

```typescript
// Remove: import { spawn, ChildProcess } from "child_process";
// Remove: import { createInterface } from "readline";
// Add:
import { query } from "@anthropic-ai/claude-agent-sdk";
import {
  initSessionPermissions,
  cleanupSessionPermissions,
  createCanUseTool,
} from "./permissions.js";
// Keep existing imports: broadcast, getState, updateAgentState, updateAgentStatus, recordAgentRun

// Update interface (lines 7-16):
interface AgentSession {
  id: string;
  agentType: string;
  abortController: AbortController;  // was: process: ChildProcess
  sessionId: string | null;
  status: "starting" | "processing" | "waiting_input" | "done" | "error";
  prompt: string;
  projectPath: string;
  startedAt: number;
}
```

- [ ] **Step 2: Replace launchAgent() (lines 60-184)**

Replace the entire `launchAgent` function. Key changes:
- No more `spawn`, use SDK `query()` in background
- `initSessionPermissions(id)` on launch
- Function stays synchronous (returns `string`)

```typescript
export function launchAgent(opts: {
  agentType: string;
  prompt: string;
  projectPath: string;
}): string {
  const id = `${opts.agentType}-${Date.now()}`;
  const abortController = new AbortController();

  initSessionPermissions(id);

  const session: AgentSession = {
    id,
    agentType: opts.agentType,
    abortController,
    sessionId: null,
    status: "starting",
    prompt: opts.prompt,
    projectPath: opts.projectPath,
    startedAt: Date.now(),
  };
  agents.set(id, session);

  console.log(`[agent:${id}] Launching via SDK`);

  updateAgentState(opts.agentType, "working");
  broadcast({ type: "agent:state-change", agentId: opts.agentType, state: "working" });
  updateAgentStatus(opts.projectPath, opts.agentType, {
    state: "working",
    lastPrompt: opts.prompt,
    totalRuns: undefined as any,
  }).catch(() => {});

  broadcastAgent(id, {
    type: "agent-tab:launched",
    agentId: id,
    agentType: opts.agentType,
    prompt: opts.prompt,
  });

  // Run SDK query in background (non-blocking)
  runAgentQuery(id, opts.prompt).catch((err) => {
    console.error(`[agent:${id}] Fatal error:`, err);
    handleAgentExit(id, 1);
  });

  return id;
}
```

- [ ] **Step 3: Add runAgentQuery() and handleSDKMessage()**

Add these new functions after `launchAgent`:

```typescript
async function runAgentQuery(agentId: string, prompt: string): Promise<void> {
  const session = agents.get(agentId)!;

  const q = query({
    prompt,
    options: {
      cwd: session.projectPath,
      agent: session.agentType,
      abortController: session.abortController,
      canUseTool: createCanUseTool(agentId, "agent-tab:permission_request"),
    },
  });

  try {
    for await (const msg of q) {
      handleSDKMessage(agentId, msg);
    }
    handleAgentExit(agentId, 0);
  } catch (err) {
    console.error(`[agent:${agentId}] Query error:`, err);
    handleAgentExit(agentId, 1);
  }
}

function handleSDKMessage(agentId: string, msg: any): void {
  const session = agents.get(agentId);
  if (!session) return;

  if (msg.type === "system" && msg.subtype === "init") {
    session.sessionId = msg.session_id;
    session.status = "processing";
    broadcastAgent(agentId, {
      type: "agent-tab:init",
      agentId,
      model: msg.model,
      sessionId: msg.session_id,
    });
    return;
  }

  if (msg.type === "assistant") {
    session.status = "processing";
    const content = msg.message?.content || [];
    for (const block of content) {
      if (block.type === "text" && block.text) {
        broadcastAgent(agentId, { type: "agent-tab:assistant", agentId, text: block.text });
      } else if (block.type === "tool_use") {
        broadcastAgent(agentId, { type: "agent-tab:tool_use", agentId, toolName: block.name });
      }
    }
    return;
  }

  if (msg.type === "result") {
    if (msg.subtype === "success") {
      const resultText: string = msg.result || "";
      const endsWithQuestion = /\?\s*$/.test(resultText.trim());

      session.status = endsWithQuestion ? "waiting_input" : "done";

      if (endsWithQuestion) {
        updateAgentState(session.agentType, "waiting_input");
        broadcast({ type: "agent:state-change", agentId: session.agentType, state: "waiting_input" });
      }

      updateAgentStatus(session.projectPath, session.agentType, {
        state: endsWithQuestion ? "waiting_input" : "done",
        lastDuration: msg.duration_ms,
        totalCost: msg.total_cost_usd || 0,
      }).catch(() => {});

      if (!endsWithQuestion) {
        recordAgentRun(session.projectPath, session.agentType, {
          timestamp: new Date().toISOString(),
          prompt: session.prompt,
          duration: msg.duration_ms || 0,
          cost: msg.total_cost_usd || 0,
          result: "success",
          summary: resultText.slice(0, 300),
        }).catch(() => {});
      }

      broadcastAgent(agentId, {
        type: "agent-tab:result",
        agentId,
        result: resultText,
        isError: false,
        duration: msg.duration_ms,
        cost: msg.total_cost_usd,
        waitingInput: endsWithQuestion,
      });
    } else {
      session.status = "error";

      updateAgentStatus(session.projectPath, session.agentType, {
        state: "failed",
        totalCost: msg.total_cost_usd || 0,
      }).catch(() => {});

      recordAgentRun(session.projectPath, session.agentType, {
        timestamp: new Date().toISOString(),
        prompt: session.prompt,
        duration: 0,
        cost: msg.total_cost_usd || 0,
        result: "error",
        summary: (msg.errors || []).join("; ").slice(0, 300),
      }).catch(() => {});

      broadcastAgent(agentId, {
        type: "agent-tab:result",
        agentId,
        result: (msg.errors || []).join("\n") || "Error",
        isError: true,
        duration: 0,
        cost: msg.total_cost_usd,
        waitingInput: false,
      });
    }
    return;
  }
}
```

- [ ] **Step 4: Commit imports, interface, launchAgent, runAgentQuery, handleSDKMessage**

```bash
git add server/src/agent-process.ts
git commit -m "feat(wip): replace spawn with SDK — launchAgent + message handling"
```

---

### Task 4b: Replace sendToAgent, stopAgent, exit handling in agent-process.ts

**Files:**
- Modify: `server/src/agent-process.ts` (lines 187-398)

- [ ] **Step 1: Add handleAgentExit()**

Add after `handleSDKMessage`. This replaces the `proc.on("exit")` handler:

```typescript
function handleAgentExit(agentId: string, code: number): void {
  const session = agents.get(agentId);
  if (!session) return;

  console.log(`[agent:${agentId}] Finished (code: ${code})`);

  if (session.status === "waiting_input") {
    console.log(`[agent:${agentId}] Waiting for user input — keeping state`);
    broadcastAgent(agentId, {
      type: "agent-tab:exit",
      agentId,
      code,
      status: "waiting_input",
    });
    return;
  }

  if (session.status !== "done" && session.status !== "error") {
    session.status = code === 0 ? "done" : "error";
  }

  const aggregated = computeAggregateState(session.agentType);
  updateAgentState(session.agentType, aggregated);
  broadcast({ type: "agent:state-change", agentId: session.agentType, state: aggregated });

  if (!hasActiveSibling(session.agentType, agentId)) {
    setTimeout(() => {
      const recheck = agents.get(agentId);
      if (recheck?.status === "waiting_input") return;
      if (!hasActiveSibling(session.agentType, agentId)) {
        updateAgentState(session.agentType, "idle");
        broadcast({ type: "agent:state-change", agentId: session.agentType, state: "idle" });
      }
    }, 10000);
  }

  broadcastAgent(agentId, {
    type: "agent-tab:exit",
    agentId,
    code,
    status: code === 0 ? "done" : "error",
  });

  cleanupSessionPermissions(agentId);
}
```

- [ ] **Step 2: Replace sendToAgent() (lines 187-276)**

```typescript
export function sendToAgent(agentId: string, text: string): boolean {
  const session = agents.get(agentId);
  if (!session?.sessionId) return false;

  // Fresh abort controller for this follow-up
  session.abortController = new AbortController();
  session.status = "processing";

  updateAgentState(session.agentType, "working");
  broadcast({ type: "agent:state-change", agentId: session.agentType, state: "working" });

  broadcastAgent(agentId, {
    type: "agent-tab:user_message",
    agentId,
    text,
  });

  console.log(`[agent:${agentId}] Follow-up: "${text.slice(0, 60)}"`);

  runResumedQuery(agentId, text).catch((err) => {
    console.error(`[agent:${agentId}] Resume error:`, err);
    handleAgentExit(agentId, 1);
  });

  return true;
}

async function runResumedQuery(agentId: string, text: string): Promise<void> {
  const session = agents.get(agentId)!;

  const q = query({
    prompt: text,
    options: {
      cwd: session.projectPath,
      resume: session.sessionId!,
      abortController: session.abortController,
      canUseTool: createCanUseTool(agentId, "agent-tab:permission_request"),
    },
  });

  try {
    for await (const msg of q) {
      handleSDKMessage(agentId, msg);
    }
    handleAgentExit(agentId, 0);
  } catch (err) {
    console.error(`[agent:${agentId}] Resume query error:`, err);
    handleAgentExit(agentId, 1);
  }
}
```

- [ ] **Step 3: Replace stopAgent() (lines 278-293)**

```typescript
export function stopAgent(agentId: string): boolean {
  const session = agents.get(agentId);
  if (!session) return false;

  session.abortController.abort();
  session.status = "done";

  cleanupSessionPermissions(agentId);

  const aggregated = computeAggregateState(session.agentType);
  const visualState = aggregated === "done" || aggregated === "failed" ? "idle" : aggregated;
  updateAgentState(session.agentType, visualState);
  broadcast({ type: "agent:state-change", agentId: session.agentType, state: visualState });

  console.log(`[agent:${agentId}] Stopped`);
  return true;
}
```

- [ ] **Step 4: Remove old handleAgentMessage() (lines 319-398)**

Delete the old `handleAgentMessage` function entirely — it's replaced by `handleSDKMessage`.

Note: Keep `broadcastAgent()` (line 400-402), `computeAggregateState()`, `hasActiveSibling()`, `hasActiveSession()`, and the getter functions (`getAgentSessions`, `getAgentSession`) unchanged — they still work with the new interface.

Note: The 200ms delay from the old `proc.on("exit")` is intentionally removed. With the SDK async iterator, messages are processed sequentially before the loop completes, so the race condition no longer exists.

- [ ] **Step 5: Verify compilation**

```bash
npx tsc --noEmit -p server/tsconfig.json 2>&1 | head -30
```

Expected: No errors.

- [ ] **Step 6: Commit**

```bash
git add server/src/agent-process.ts
git commit -m "feat: replace sendToAgent/stopAgent/exit with SDK in agent-process.ts"
```

---

### Task 5: Refactor cli.ts to use SDK

**Files:**
- Modify: `server/src/cli.ts` (lines 53-131, 133-141, 176-203)

- [ ] **Step 1: Update imports (line 1-5)**

```typescript
// Remove:
import { spawn } from "child_process";
import { createInterface } from "readline";

// Add:
import { query } from "@anthropic-ai/claude-agent-sdk";
import {
  initSessionPermissions,
  cleanupSessionPermissions,
  createCanUseTool,
} from "./permissions.js";

// Keep:
import { broadcast } from "./ws.js";
import { launchAgent } from "./agent-process.js";
import { getState } from "./state.js";
```

- [ ] **Step 2: Update module-level state (lines 7-10) and initCli (line 48-51)**

```typescript
// Replace:
let currentProcess: ReturnType<typeof spawn> | null = null;

// With:
let currentAbortController: AbortController | null = null;

// Keep the rest:
let projectPath: string | null = null;
let sessionId: string | null = null;
let isProcessing = false;
```

Also update `initCli()` to initialize session permissions once:

```typescript
export function initCli(path: string): void {
  projectPath = path;
  initSessionPermissions("cli");  // ← add this line
  console.log(`[cli] Initialized for project: ${path}`);
}
```

- [ ] **Step 3: Replace sendMessage() (lines 53-131)**

```typescript
const CLI_SESSION_KEY = "cli";

export async function sendMessage(text: string): Promise<void> {
  if (!projectPath) return;
  if (isProcessing) {
    broadcast({ type: "cli:error", message: "Claude esta procesando, espera..." } as any);
    return;
  }

  isProcessing = true;
  currentAbortController = new AbortController();
  // NOTE: do NOT call initSessionPermissions here — it's called once in initCli()
  // so "Allow All" persists across messages within the same CLI session.

  const systemPrompt = buildSystemPrompt();

  const options: any = {
    cwd: projectPath,
    abortController: currentAbortController,
    disallowedTools: ["Agent"],
    canUseTool: createCanUseTool(CLI_SESSION_KEY, "cli:permission_request"),
  };

  if (systemPrompt) {
    options.systemPrompt = {
      type: "preset" as const,
      preset: "claude_code" as const,
      append: systemPrompt,
    };
  }

  if (sessionId) {
    options.resume = sessionId;
  }

  let fullResponse = "";

  try {
    const q = query({ prompt: text, options });

    for await (const msg of q) {
      if (msg.type === "assistant") {
        for (const block of (msg.message?.content || [])) {
          if (block.type === "text") fullResponse += block.text;
        }
      }
      if (msg.type === "result" && msg.subtype === "success") {
        fullResponse = msg.result || "";
      }

      handleCliSDKMessage(msg);
    }
  } catch (err) {
    broadcast({ type: "cli:error", message: `Error: ${err}` } as any);
  } finally {
    isProcessing = false;
    currentAbortController = null;
    tryDispatchAgent(fullResponse);
  }
}
```

- [ ] **Step 4: Replace stopCli() (lines 133-141)**

```typescript
export function stopCli(): void {
  if (currentAbortController) {
    currentAbortController.abort();
    currentAbortController = null;
  }
  isProcessing = false;
  sessionId = null;
  projectPath = null;
  cleanupSessionPermissions(CLI_SESSION_KEY);
}
```

- [ ] **Step 5: Replace handleCliMessage with handleCliSDKMessage (lines 176-203)**

```typescript
function handleCliSDKMessage(msg: any): void {
  if (msg.type === "system" && msg.subtype === "init") {
    sessionId = msg.session_id;
    broadcast({ type: "cli:init", sessionId: msg.session_id, model: msg.model } as any);
    return;
  }

  if (msg.type === "assistant") {
    for (const block of (msg.message?.content || [])) {
      if (block.type === "text" && block.text) {
        broadcast({ type: "cli:assistant", text: block.text } as any);
      } else if (block.type === "tool_use") {
        broadcast({ type: "cli:tool_use", toolName: block.name } as any);
      }
    }
    return;
  }

  if (msg.type === "result") {
    const isSuccess = msg.subtype === "success";
    broadcast({
      type: "cli:result",
      result: isSuccess ? msg.result : (msg.errors || []).join("\n"),
      isError: !isSuccess,
      duration: isSuccess ? msg.duration_ms : 0,
      cost: msg.total_cost_usd,
    } as any);
    return;
  }
}
```

- [ ] **Step 6: Verify compilation**

```bash
npx tsc --noEmit -p server/tsconfig.json 2>&1 | head -30
```

- [ ] **Step 7: Commit**

```bash
git add server/src/cli.ts
git commit -m "feat: replace spawn with Claude Agent SDK in cli.ts"
```

---

### Task 6: Add permission endpoint in routes.ts

**Files:**
- Modify: `server/src/routes.ts` (add new route near line 355)

- [ ] **Step 1: Import resolvePermission**

Add to imports at top of routes.ts:

```typescript
import { resolvePermission } from "./permissions.js";
```

- [ ] **Step 2: Add POST /api/permit endpoint**

Add after the existing agent routes (after line ~355):

```typescript
app.post("/api/permit", (req, res) => {
  const { requestId, decision, toolName, allowAll } = req.body;

  if (!requestId || !decision || !toolName) {
    res.status(400).json({ error: "Missing requestId, decision, or toolName" });
    return;
  }

  const resolved = resolvePermission(requestId, decision, toolName, allowAll ?? false);
  if (!resolved) {
    res.status(404).json({ error: "Request not found or expired" });
    return;
  }

  res.json({ ok: true });
});
```

- [ ] **Step 3: Verify compilation**

```bash
npx tsc --noEmit -p server/tsconfig.json 2>&1 | head -20
```

- [ ] **Step 4: Commit**

```bash
git add server/src/routes.ts
git commit -m "feat: add POST /api/permit endpoint for permission resolution"
```

---

### Task 7: Handle permission WS events in ws-client.ts

**Files:**
- Modify: `client/src/ws-client.ts` (lines 48-122, add cases)

- [ ] **Step 1: Add permission request handler for agent-tab**

Add after the `agent-tab:exit` case (around line 122):

```typescript
case "agent-tab:permission_request": {
  const store = useOfficeStore.getState();
  store.appendAgentMessage(data.agentId, {
    role: "permission",
    content: JSON.stringify({
      requestId: data.requestId,
      toolName: data.toolName,
      input: data.input,
    }),
    timestamp: Date.now(),
  });
  break;
}

case "agent-tab:permission_timeout": {
  // The permission card will check resolved state and show "Expirado"
  // No additional store action needed — the card handles it via the HTTP 404
  break;
}
```

- [ ] **Step 2: Add permission request handler for cli**

Add in the CLI message handler section:

```typescript
case "cli:permission_request": {
  const store = useOfficeStore.getState();
  store.appendChatMessage({
    role: "permission",
    content: JSON.stringify({
      requestId: data.requestId,
      toolName: data.toolName,
      input: data.input,
    }),
    timestamp: Date.now(),
  });
  break;
}

case "cli:permission_timeout":
  break;
```

- [ ] **Step 3: Commit**

```bash
git add client/src/ws-client.ts
git commit -m "feat: handle permission WS events in ws-client"
```

---

### Task 8: Create PermissionCard component

**Files:**
- Create: `client/src/components/PermissionCard.tsx`

- [ ] **Step 1: Create the component**

```tsx
// client/src/components/PermissionCard.tsx
import { useState, useEffect } from "react";

interface PermissionCardProps {
  requestId: string;
  toolName: string;
  input: Record<string, unknown>;
  onDecision: (requestId: string, decision: "allow" | "deny", toolName: string, allowAll: boolean) => void;
}

function getToolDetail(toolName: string, input: Record<string, unknown>): string {
  switch (toolName) {
    case "Edit":
    case "Write":
    case "Read":
      return (input.file_path as string) || "";
    case "Bash":
      return ((input.command as string) || "").slice(0, 120);
    case "Glob":
      return (input.pattern as string) || "";
    case "Grep":
      return `${input.pattern || ""} ${input.path || ""}`.trim();
    default:
      return toolName;
  }
}

export default function PermissionCard({ requestId, toolName, input, onDecision }: PermissionCardProps) {
  const [resolved, setResolved] = useState<"allow" | "deny" | "timeout" | null>(null);
  const detail = getToolDetail(toolName, input);

  // Auto-expire after 60s if no decision
  useEffect(() => {
    if (resolved) return;
    const timer = setTimeout(() => setResolved("timeout"), 60_000);
    return () => clearTimeout(timer);
  }, [resolved]);

  const handleDecision = (decision: "allow" | "deny", allowAll: boolean) => {
    if (resolved) return; // prevent double-click or click after timeout
    setResolved(decision);
    onDecision(requestId, decision, toolName, allowAll);
  };

  if (resolved) {
    const labels = { allow: "✓ Permitido", deny: "✗ Denegado", timeout: "⏰ Expirado" };
    const colors = { allow: "#86efac", deny: "#fca5a5", timeout: "#fbbf24" };
    return (
      <div style={{
        padding: "4px 8px",
        margin: "4px 0",
        fontSize: "0.85em",
        color: colors[resolved],
        opacity: 0.8,
      }}>
        {labels[resolved]}: {toolName} {detail}
      </div>
    );
  }

  return (
    <div style={{
      background: "rgba(251, 191, 36, 0.12)",
      borderLeft: "3px solid #f59e0b",
      borderRadius: "4px",
      padding: "8px 12px",
      margin: "6px 0",
    }}>
      <div style={{ fontWeight: "bold", marginBottom: "4px", color: "#fbbf24", fontSize: "0.9em" }}>
        🔐 Permiso requerido
      </div>
      <div style={{ fontSize: "0.85em", marginBottom: "8px", color: "#e5e7eb" }}>
        <strong>{toolName}</strong>: <code style={{ fontSize: "0.9em" }}>{detail}</code>
      </div>
      <div style={{ display: "flex", gap: "6px" }}>
        <button
          onClick={() => handleDecision("allow", false)}
          style={{
            background: "#166534",
            color: "#fff",
            border: "none",
            borderRadius: "3px",
            padding: "4px 10px",
            cursor: "pointer",
            fontSize: "0.8em",
          }}
        >
          Permitir
        </button>
        <button
          onClick={() => handleDecision("deny", false)}
          style={{
            background: "#991b1b",
            color: "#fff",
            border: "none",
            borderRadius: "3px",
            padding: "4px 10px",
            cursor: "pointer",
            fontSize: "0.8em",
          }}
        >
          Denegar
        </button>
        <button
          onClick={() => handleDecision("allow", true)}
          style={{
            background: "#1e40af",
            color: "#fff",
            border: "none",
            borderRadius: "3px",
            padding: "4px 10px",
            cursor: "pointer",
            fontSize: "0.8em",
          }}
        >
          Permitir siempre
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/PermissionCard.tsx
git commit -m "feat: add PermissionCard component for interactive permissions"
```

---

### Task 9: Integrate PermissionCard in AgentTab

**Files:**
- Modify: `client/src/components/AgentTab.tsx` (lines 73-116)

- [ ] **Step 1: Import PermissionCard and add handler**

Add import at top:

```typescript
import PermissionCard from "./PermissionCard";
```

Add permission decision handler inside the component (near `sendResponse`, around line 30):

```typescript
const handlePermissionDecision = async (
  requestId: string,
  decision: "allow" | "deny",
  toolName: string,
  allowAll: boolean
) => {
  try {
    await fetch(`http://127.0.0.1:4800/api/permit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId, decision, toolName, allowAll }),
    });
  } catch (err) {
    console.error("Permission response failed:", err);
  }
};
```

- [ ] **Step 2: Add permission card rendering in message loop (lines 73-95)**

Add a case for `role === "permission"` in the message rendering section, after the existing tool/system cases:

```tsx
{msg.role === "permission" && (() => {
  const data = JSON.parse(msg.content);
  return (
    <PermissionCard
      requestId={data.requestId}
      toolName={data.toolName}
      input={data.input}
      onDecision={handlePermissionDecision}
    />
  );
})()}
```

- [ ] **Step 3: Commit**

```bash
git add client/src/components/AgentTab.tsx
git commit -m "feat: integrate PermissionCard in AgentTab"
```

---

### Task 10: Integrate PermissionCard in ChatPanel

**Files:**
- Modify: `client/src/components/ChatPanel.tsx` (lines 22-52 WS handler, lines 93-113 rendering)

**IMPORTANT:** ChatPanel has its OWN WebSocket connection (line 22) separate from `ws-client.ts`. CLI permission events must be handled inside ChatPanel's `ws.onmessage` handler directly.

- [ ] **Step 1: Import PermissionCard and add handler**

Add import at top:

```typescript
import PermissionCard from "./PermissionCard";
```

Add handler inside the component (near `sendMessage`, around line 58):

```typescript
const handlePermissionDecision = async (
  requestId: string,
  decision: "allow" | "deny",
  toolName: string,
  allowAll: boolean
) => {
  try {
    await fetch(`http://127.0.0.1:4800/api/permit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId, decision, toolName, allowAll }),
    });
  } catch (err) {
    console.error("Permission response failed:", err);
  }
};
```

- [ ] **Step 2: Add CLI permission events to ChatPanel's OWN WebSocket handler (lines 27-52)**

Inside the `switch (data.type)` block in ChatPanel's `ws.onmessage` (line 27), add these cases:

```typescript
case "cli:permission_request":
  appendMsg({
    role: "permission",
    content: JSON.stringify({
      requestId: data.requestId,
      toolName: data.toolName,
      input: data.input,
    }),
    timestamp: Date.now(),
  });
  break;

case "cli:permission_timeout":
  appendMsg({
    role: "system",
    content: `Permiso expirado: ${data.toolName} (60s timeout)`,
    timestamp: Date.now(),
  });
  break;
```

- [ ] **Step 3: Add permission card rendering in message loop (lines 93-113)**

Add after the existing system message case:

```tsx
{msg.role === "permission" && (() => {
  const data = JSON.parse(msg.content);
  return (
    <PermissionCard
      requestId={data.requestId}
      toolName={data.toolName}
      input={data.input}
      onDecision={handlePermissionDecision}
    />
  );
})()}
```

- [ ] **Step 4: Commit**

```bash
git add client/src/components/ChatPanel.tsx
git commit -m "feat: integrate PermissionCard in ChatPanel with own WS handler"
```

---

### Task 11: End-to-end verification

- [ ] **Step 1: Build all packages**

```bash
npm run build
```

Expected: No build errors.

- [ ] **Step 2: Start dev servers**

```bash
npm run dev
```

- [ ] **Step 3: Connect to a project and launch an agent**

From the UI:
1. Connect to a project directory
2. Launch an agent with a prompt that requires file edits (e.g., "Add a comment to the top of package.json")
3. Verify the permission card appears in AgentTab
4. Click "Permitir" — verify the agent continues
5. Try "Denegar" on a second permission — verify the agent handles denial

- [ ] **Step 4: Test ChatPanel permissions**

1. Send a message in the main chat that triggers a tool (e.g., "Read and summarize the README")
2. Verify permission card appears if the tool needs approval
3. Click "Permitir siempre" — verify subsequent same-tool requests auto-approve

- [ ] **Step 5: Test timeout**

1. Launch an agent that triggers a permission
2. Wait 60 seconds without clicking
3. Verify it auto-denies and the agent handles it gracefully

- [ ] **Step 6: Final commit**

```bash
git add -A
git commit -m "feat: interactive permissions via Claude Agent SDK

Replace spawn('claude') with SDK query() in both agent-process.ts and
cli.ts. Permission requests flow through WebSocket to the frontend
where users approve/deny via PermissionCard component.

Features:
- canUseTool callback intercepts permission requests
- Permission cards in AgentTab and ChatPanel
- Allow / Deny / Allow All (per session) buttons
- 60s timeout with auto-deny
- Shared permissions.ts module"
```
