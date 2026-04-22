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

// No timeout — user can take as long as they want to respond
const PERMISSION_TIMEOUT_MS = 0;

/** Initialize allow-all set for a session */
export function initSessionPermissions(sessionKey: string): void {
  sessionAllowAll.set(sessionKey, new Set());
}

/** Clean up session permission state */
export function cleanupSessionPermissions(sessionKey: string): void {
  sessionAllowAll.delete(sessionKey);
  // Collect matching IDs first to avoid mutating Map during iteration
  const toCleanup = [...pendingPermissions.entries()]
    .filter(([reqId]) => reqId.startsWith(sessionKey));
  for (const [reqId, pending] of toCleanup) {
    clearTimeout(pending.timer);
    pending.resolve({ behavior: "deny", message: "Session ended" });
    pendingPermissions.delete(reqId);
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
    const allowed = sessionAllowAll.get(sessionKey);
    if (allowed?.has(toolName)) {
      return { behavior: "allow" };
    }

    const requestId = `${sessionKey}-perm-${crypto.randomUUID()}`;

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

/**
 * Create a PreToolUse hook for a session.
 * Hooks run at step 1 (BEFORE permission mode), so they work even with bypassPermissions.
 * Returns the hooks option to pass to query().
 */
export function createPermissionHooks(
  sessionKey: string,
  wsEventType: "agent-tab:permission_request" | "cli:permission_request",
  agentType?: string,
): Record<string, any[]> {
  // agentType is used for visual state changes (sprites use agentType, not process ID)
  const stateId = agentType || sessionKey;
  return {
    PreToolUse: [
      {
        hooks: [
          async (input: any, toolUseID: string | undefined, { signal }: { signal: AbortSignal }) => {
            const toolName = input.tool_name as string;
            const toolInput = (input.tool_input || {}) as Record<string, unknown>;

            // Safe tools that never need permission
            const SAFE_TOOLS = new Set([
              "Read", "Glob", "Grep", "LSP",
              "TodoRead", "TodoWrite",
              "WebSearch", "WebFetch",
            ]);
            if (SAFE_TOOLS.has(toolName)) {
              return {};  // auto-allow read-only tools
            }

            // Check session "allow all" memory (* = wildcard for all tools)
            const allowed = sessionAllowAll.get(sessionKey);
            if (allowed?.has("*") || allowed?.has(toolName)) {
              return {};  // empty = continue (allow)
            }

            const requestId = `${sessionKey}-perm-${crypto.randomUUID()}`;

            // Broadcast permission request to frontend
            broadcast({
              type: wsEventType,
              agentId: sessionKey,
              requestId,
              toolName,
              input: toolInput,
            });

            // Signal that agent needs user attention
            broadcast({
              type: "agent:state-change",
              agentId: stateId,
              state: "waiting_input",
            });

            // Wait for user decision — no timeout, user takes as long as needed
            return new Promise<any>((resolve) => {
              pendingPermissions.set(requestId, {
                resolve: (result) => {
                  // Restore working state
                  broadcast({
                    type: "agent:state-change",
                    agentId: stateId,
                    state: "working",
                  });

                  if (result.behavior === "allow") {
                    resolve({});  // empty = continue
                  } else {
                    resolve({
                      hookSpecificOutput: {
                        hookEventName: "PreToolUse",
                        permissionDecision: "deny",
                        permissionDecisionReason: result.message,
                      },
                    });
                  }
                },
                toolName,
                timer: 0 as any,
              });

              signal.addEventListener("abort", () => {
                pendingPermissions.delete(requestId);
                resolve({
                  hookSpecificOutput: {
                    hookEventName: "PreToolUse",
                    permissionDecision: "deny",
                    permissionDecisionReason: "Agent stopped",
                  },
                });
              }, { once: true });
            });
          },
        ],
      },
    ],
  };
}

/** Allow all tools for a session and resolve any pending requests */
export function allowAllForSession(sessionKey: string, agentType?: string): number {
  // Mark session as "allow everything" by setting a wildcard
  const allowed = sessionAllowAll.get(sessionKey);
  if (allowed) {
    allowed.add("*"); // wildcard = allow all tools
  }

  // Resolve all pending permissions for this session
  let resolved = 0;
  for (const [reqId, pending] of pendingPermissions) {
    if (reqId.startsWith(sessionKey)) {
      clearTimeout(pending.timer);
      pending.resolve({ behavior: "allow" });
      pendingPermissions.delete(reqId);
      resolved++;
    }
  }

  // Broadcast so frontend can collapse all permission cards
  broadcast({
    type: "agent-tab:permit-all",
    agentId: sessionKey,
  });

  // Restore working state
  if (agentType) {
    broadcast({
      type: "agent:state-change",
      agentId: agentType,
      state: "working",
    });
  }

  return resolved;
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
