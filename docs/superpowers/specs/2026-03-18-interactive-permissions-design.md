# Interactive Permissions via Claude Agent SDK

**Date:** 2026-03-18
**Status:** Draft

## Problem

Agents launched from oficina-pixelart's UI use `spawn("claude", ["-p", ...])` with stdin closed. When Claude needs a permission (e.g., Edit a file), it can't prompt the user — the process just fails or blocks. Users are stuck and can't work from the frontend.

The CLI module (`cli.ts`) has the same problem — it also spawns `claude -p` with stdin closed.

## Solution

Replace `spawn("claude", ...)` with the **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk` v0.2.x). The SDK's `canUseTool` callback lets us intercept permission requests, forward them to the frontend via WebSocket, and wait for the user's decision.

Both `agent-process.ts` (agent tabs) and `cli.ts` (ChatPanel) will be migrated.

## Architecture

```
AgentTab/ChatPanel UI          WebSocket               Server (agent-process.ts / cli.ts)
    │                              │                          │
    │                              │    query({ canUseTool }) │
    │                              │◄─────────────────────────┤ SDK asks permission
    │  *:permission_request        │                          │
    │◄─────────────────────────────┤                          │
    │                              │                          │
    │  User clicks [Allow]         │                          │
    │─────────────────────────────►│                          │
    │  POST /api/permit            │─────────────────────────►│
    │                              │     resolve Promise      │
    │                              │     → { behavior: "allow" }
    │                              │                          │
    │                              │    SDK continues         │
```

## Scope

### In Scope
- Replace `spawn` with SDK `query()` in `agent-process.ts` for agent launches
- Replace `spawn` with SDK `query()` in `cli.ts` for ChatPanel sessions
- Shared `canUseTool` factory + permission resolution logic (new `permissions.ts` module)
- New HTTP endpoint `POST /api/permit` to receive user decisions
- New WS events `agent-tab:permission_request` and `cli:permission_request`
- Permission card component reused in both AgentTab and ChatPanel
- "Allow All" per tool type per session (in-memory, not persisted)
- 60-second timeout on pending permissions (auto-deny + notification)

### Out of Scope
- Persisting "Allow All" to settings.json
- Custom permission rules per agent type
- Diff preview in permission cards
- `node-pty` (not needed with SDK approach)
- New visual agent state for "waiting_permission" (stays as "working")

## Detailed Design

### 0. Shared Types (update FIRST — other modules depend on these)

In `shared/src/types.ts`:

```typescript
// Extend message role union
type MessageRole = "user" | "assistant" | "system" | "tool" | "permission";

// Permission request WS event
interface PermissionRequestEvent {
  type: "agent-tab:permission_request" | "cli:permission_request";
  agentId: string;      // agent process ID or "cli"
  requestId: string;    // unique, used to resolve
  toolName: string;
  input: Record<string, unknown>;
}

// Permission response (HTTP body)
interface PermissionResponse {
  requestId: string;
  decision: "allow" | "deny";
  toolName: string;     // needed for "allow all" tracking
  allowAll: boolean;
}
```

Also update `AgentMessage` role in `client/src/store.ts`:
```typescript
role: "user" | "assistant" | "system" | "tool" | "permission";
```

### 1. Server: New `permissions.ts` Module

Shared permission logic used by both `agent-process.ts` and `cli.ts`.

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
  // Also clean any pending requests for this session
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

    // Generate unique request ID (crypto.randomUUID avoids collisions)
    const requestId = `${sessionKey}-perm-${crypto.randomUUID()}`;

    // Broadcast to frontend
    broadcast({
      type: wsEventType,
      agentId: sessionKey,
      requestId,
      toolName,
      input,
    });

    // Wait for user decision with timeout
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

      // If abort signal fires, deny automatically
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
      // Extract session key from requestId (everything before "-perm-")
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

### 2. Server: `agent-process.ts` Changes

#### Install dependency

```bash
npm install @anthropic-ai/claude-agent-sdk -w server
```

#### AgentSession interface change

```typescript
// Before
interface AgentSession {
  id: string;
  agentType: string;
  process: ChildProcess;        // ← removed
  sessionId: string | null;
  status: "starting" | "processing" | "waiting_input" | "done" | "error";
  prompt: string;
  projectPath: string;
  startedAt: number;
}

// After
interface AgentSession {
  id: string;
  agentType: string;
  abortController: AbortController;  // ← replaces process
  sessionId: string | null;
  status: "starting" | "processing" | "waiting_input" | "done" | "error";
  prompt: string;
  projectPath: string;
  startedAt: number;
}
```

#### Replace `launchAgent()`

```typescript
import { query } from "@anthropic-ai/claude-agent-sdk";
import {
  initSessionPermissions,
  cleanupSessionPermissions,
  createCanUseTool
} from "./permissions.js";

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

  // Broadcast launch (same as before)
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

  // Run SDK query in background (non-blocking — keeps launchAgent synchronous)
  runAgentQuery(id, opts.prompt).catch((err) => {
    console.error(`[agent:${id}] Fatal error:`, err);
    handleAgentExit(id, 1);
  });

  return id;  // synchronous return — no change to route handler
}
```

Note: `launchAgent` stays synchronous (returns `string`, not `Promise<string>`). The async SDK query runs in the background via `runAgentQuery()`. Route handler does not need changes.

#### Core SDK query runner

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
    // Iterator completed normally → agent finished
    handleAgentExit(agentId, 0);
  } catch (err) {
    console.error(`[agent:${agentId}] Query error:`, err);
    handleAgentExit(agentId, 1);
  }
}
```

#### Message mapping (SDK → existing WS events)

Preserves ALL existing logic: `updateAgentStatus`, `recordAgentRun`, `waiting_input` detection.

```typescript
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

      // Broadcast visual state (same as current)
      if (endsWithQuestion) {
        updateAgentState(session.agentType, "waiting_input");
        broadcast({ type: "agent:state-change", agentId: session.agentType, state: "waiting_input" });
      }

      // Persist status + record run (same as current)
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
      // Error subtypes: error_max_turns, error_during_execution, etc.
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

  // Skip other message types (hooks, status, etc.)
}
```

#### Exit handling (replaces `proc.on("exit")`)

Preserves: aggregate state computation, 10s idle transition, waiting_input preservation.

```typescript
function handleAgentExit(agentId: string, code: number): void {
  const session = agents.get(agentId);
  if (!session) return;

  // Same 200ms-equivalent logic, but since SDK iterator completes after result,
  // the result message has already been processed by handleSDKMessage.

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

  // Aggregate state across sibling sessions (same as current)
  const aggregated = computeAggregateState(session.agentType);
  updateAgentState(session.agentType, aggregated);
  broadcast({ type: "agent:state-change", agentId: session.agentType, state: aggregated });

  // 10-second idle transition (same as current)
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

  // Clean up permission state
  cleanupSessionPermissions(agentId);
}
```

#### `sendToAgent()` changes

Creates a **fresh** AbortController for each resumed query.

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

  // Run resumed query in background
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

#### `stopAgent()` changes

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

### 3. Server: `cli.ts` Changes

The CLI module has unique features that must be preserved:

- `buildSystemPrompt()` — dispatcher system prompt with agent list
- `--append-system-prompt` and `--disallowed-tools` flags
- `tryDispatchAgent()` — parses response for `json:agent-dispatch` blocks
- Singleton session with `sessionId` for resume

#### Updated `sendMessage()`

```typescript
import { query } from "@anthropic-ai/claude-agent-sdk";
import {
  initSessionPermissions,
  cleanupSessionPermissions,
  createCanUseTool
} from "./permissions.js";

const CLI_SESSION_KEY = "cli";
let currentAbortController: AbortController | null = null;
let sessionId: string | null = null;
let isProcessing = false;
let projectPath: string | null = null;

export async function sendMessage(text: string): Promise<void> {
  if (!projectPath) return;
  if (isProcessing) {
    broadcast({ type: "cli:error", message: "Claude esta procesando, espera..." } as any);
    return;
  }

  isProcessing = true;
  currentAbortController = new AbortController();
  initSessionPermissions(CLI_SESSION_KEY);

  const systemPrompt = buildSystemPrompt();

  const options: any = {
    cwd: projectPath,
    abortController: currentAbortController,
    disallowedTools: ["Agent"],
    canUseTool: createCanUseTool(CLI_SESSION_KEY, "cli:permission_request"),
  };

  if (systemPrompt) {
    options.systemPrompt = {
      type: "preset",
      preset: "claude_code",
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
      // Capture text for dispatch detection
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

#### Updated `stopCli()`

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

### 4. Server: `routes.ts` — Permission Endpoint

Single endpoint for both agent and CLI permissions:

```typescript
import { resolvePermission } from "./permissions.js";

app.post("/api/permit", (req, res) => {
  const { requestId, decision, toolName, allowAll } = req.body;

  if (!requestId || !decision || !toolName) {
    return res.status(400).json({ error: "Missing requestId, decision, or toolName" });
  }

  const resolved = resolvePermission(requestId, decision, toolName, allowAll ?? false);
  if (!resolved) {
    return res.status(404).json({ error: "Request not found or expired" });
  }

  res.json({ ok: true });
});
```

### 5. Frontend: Permission Card Component

New file: `client/src/components/PermissionCard.tsx`

```typescript
interface PermissionCardProps {
  requestId: string;
  agentId: string;
  toolName: string;
  input: Record<string, unknown>;
  onDecision: (requestId: string, decision: "allow" | "deny", toolName: string, allowAll: boolean) => void;
  resolved?: { decision: "allow" | "deny" };  // after user decides
}
```

**Visual design:**
- Background: semi-transparent amber/yellow (`#fef3c7` / `rgba(251, 191, 36, 0.15)`) to stand out
- Border-left: 3px solid amber
- Icon: lock/shield emoji or SVG
- Title: "Permiso requerido" (bold)
- Body: tool name + relevant detail from input
- Buttons row: `[Permitir]` (green) `[Denegar]` (red) `[Permitir siempre]` (blue)
- After decision: card collapses to one-line: "✓ Permitido: Edit src/app.tsx" or "✗ Denegado: Bash rm -rf"

**Input display logic:**
| Tool | Show from `input` |
|------|------|
| Edit | `input.file_path` |
| Write | `input.file_path` |
| Read | `input.file_path` |
| Bash | `input.command` (truncated to 120 chars) |
| Glob | `input.pattern` |
| Grep | `input.pattern` + `input.path` |
| Other | toolName only |

**onDecision handler** calls `POST /api/permit` with the response body.

### 6. Frontend: WebSocket Event Handling

In `ws-client.ts`, add cases inside the existing message handler:

```typescript
case "agent-tab:permission_request":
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

case "cli:permission_request":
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

case "agent-tab:permission_timeout":
case "cli:permission_timeout":
  // Could update the permission card to show "Expirado" state
  break;
```

### 7. Frontend: AgentTab.tsx and ChatPanel.tsx Changes

In the message rendering loop, when `msg.role === "permission"`:

```tsx
{msg.role === "permission" && (
  <PermissionCard
    {...JSON.parse(msg.content)}
    agentId={agentId}
    onDecision={handlePermissionDecision}
    resolved={permissionDecisions[JSON.parse(msg.content).requestId]}
  />
)}
```

Permission decisions stored in local component state: `Record<requestId, { decision }>`.

## Migration Path

1. Update shared types (`shared/src/types.ts`) — add `MessageRole`, permission interfaces
2. Update store types (`client/src/store.ts`) — add `"permission"` to role union
3. Install `@anthropic-ai/claude-agent-sdk` in server workspace
4. Create `server/src/permissions.ts` — shared permission logic
5. Refactor `server/src/agent-process.ts` — replace spawn with SDK query
6. Refactor `server/src/cli.ts` — replace spawn with SDK query
7. Add `POST /api/permit` endpoint in `routes.ts`
8. Create `client/src/components/PermissionCard.tsx`
9. Update `client/src/ws-client.ts` — handle permission WS events
10. Update `client/src/components/AgentTab.tsx` — render permission cards
11. Update `client/src/components/ChatPanel.tsx` — render permission cards
12. Test with a real agent that triggers permissions

## Risks & Mitigations

| Risk | Mitigation |
|------|------------|
| SDK message types don't map 1:1 to current events | Message mapping layer handles translation; test each event type |
| SDK version changes break API | Pin exact version in package.json (`@anthropic-ai/claude-agent-sdk@0.2.x`) |
| `canUseTool` Promise never resolves (user ignores) | 60s timeout with auto-deny + timeout notification to frontend |
| Agent SDK auth differs from CLI | SDK uses same auth as CLI (same plan/subscription) — verified |
| Existing agent .md files use CLI-specific features | SDK supports `agent` option that reads `.claude/agents/*.md` |
| AbortController reuse after resume | Fresh AbortController created for each `sendToAgent` / resumed query |
| CLI's `tryDispatchAgent` and `systemPrompt` features | Explicitly preserved in cli.ts migration with SDK equivalents |
| SDK `systemPrompt` option doesn't support `--append-system-prompt` exactly | Use `{ type: "preset", preset: "claude_code", append: "..." }` format |

## Success Criteria

- User can launch agents from UI and see permission cards when Claude needs approval
- Allow / Deny / Allow All buttons work correctly
- "Allow All" persists per tool type per agent session (resets on new launch)
- ChatPanel also shows permission cards for CLI sessions
- CLI dispatcher (`tryDispatchAgent`) still works after migration
- No regression in existing agent message streaming, state transitions, or office-config updates
- 60s timeout auto-denies and notifies the user
- Same cost/billing as current CLI approach
