import { describe, it, expect } from "vitest";
import { executeStep } from "../../src/engine/step-executor.js";
import type { StepDef } from "@oficina/shared";

describe("step-executor", () => {
  it("executes an agent step and returns output", async () => {
    const step: StepDef = { id: "test", agent: "flow-analyzer", prompt: "Analyze auth", output: "analysis" };
    const result = await executeStep(step, {
      projectPath: "/tmp",
      launchAndWait: async (agentType, prompt) => {
        expect(agentType).toBe("flow-analyzer");
        return { success: true, result: "Auth uses JWT" };
      },
      runCommand: async () => ({ exitCode: 0, output: "" }),
    });
    expect(result.success).toBe(true);
    expect(result.output).toBe("Auth uses JWT");
  });

  it("executes a git-commit action", async () => {
    const step: StepDef = { id: "commit", action: "git-commit", message: "feat: auto" };
    const result = await executeStep(step, {
      projectPath: "/tmp",
      launchAndWait: async () => ({ success: true, result: "" }),
      runCommand: async (cmd) => {
        expect(cmd).toContain("git");
        return { exitCode: 0, output: "committed" };
      },
    });
    expect(result.success).toBe(true);
  });

  it("handles agent failure", async () => {
    const step: StepDef = { id: "fail", agent: "broken", prompt: "Do something" };
    const result = await executeStep(step, {
      projectPath: "/tmp",
      launchAndWait: async () => ({ success: false, result: "", error: "Crashed" }),
      runCommand: async () => ({ exitCode: 0, output: "" }),
    });
    expect(result.success).toBe(false);
    expect(result.error).toBe("Crashed");
  });
});
