import type { AgentLaunchFn } from "./workflow-orchestrator.js";

// These functions will be imported from agent-process.ts
// We need to check what's actually exported
export function createAgentBridge(
  projectPath: string,
  launchAgentFn: (opts: { agentType: string; prompt: string; projectPath: string }) => string,
  getSessionFn: (id: string) => any,
): AgentLaunchFn {
  return async (agentType: string, prompt: string) => {
    try {
      const agentId = launchAgentFn({ agentType, prompt, projectPath });
      return await waitForCompletion(agentId, getSessionFn);
    } catch (err: any) {
      return { success: false, result: "", error: err.message || "Agent launch failed" };
    }
  };
}

function waitForCompletion(
  agentId: string,
  getSessionFn: (id: string) => any,
  timeoutMs = 600_000,
): Promise<{ success: boolean; result: string; error?: string }> {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const check = setInterval(() => {
      const session = getSessionFn(agentId);
      if (!session) {
        clearInterval(check);
        resolve({ success: false, result: "", error: "Session not found" });
        return;
      }
      // Agent completed — "done" or "waiting_input" (agents now always go to waiting_input after responding)
      if (session.status === "done" || session.status === "waiting_input") {
        clearInterval(check);
        const result = session.lastResultText || session.lastResult || "Completed";
        resolve({ success: true, result: result.slice(0, 4000) });
        return;
      }
      if (session.status === "error") {
        clearInterval(check);
        resolve({ success: false, result: "", error: session.lastError || "Agent error" });
        return;
      }
      if (Date.now() - startTime > timeoutMs) {
        clearInterval(check);
        resolve({ success: false, result: "", error: "Agent timed out" });
      }
    }, 2000);
  });
}
