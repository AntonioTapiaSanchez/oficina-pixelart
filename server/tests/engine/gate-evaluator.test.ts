import { describe, it, expect } from "vitest";
import { evaluateGate } from "../../src/engine/gate-evaluator.js";
import type { GateDef } from "@oficina/shared";

describe("gate-evaluator", () => {
  it("auto gate passes immediately", async () => {
    const gate: GateDef = { type: "auto" };
    const result = await evaluateGate(gate, { runCommand: async () => ({ exitCode: 0, output: "" }) });
    expect(result).toEqual({ passed: true });
  });

  it("test-pass gate passes on exit code 0", async () => {
    const gate: GateDef = { type: "test-pass", command: "npm test" };
    const result = await evaluateGate(gate, {
      runCommand: async (cmd) => {
        expect(cmd).toBe("npm test");
        return { exitCode: 0, output: "All tests passed" };
      },
    });
    expect(result).toEqual({ passed: true, output: "All tests passed" });
  });

  it("test-pass gate fails on non-zero exit", async () => {
    const gate: GateDef = { type: "test-pass", command: "npm test" };
    const result = await evaluateGate(gate, {
      runCommand: async () => ({ exitCode: 1, output: "2 tests failed" }),
    });
    expect(result).toEqual({ passed: false, output: "2 tests failed" });
  });

  it("approval gate returns needs-approval", async () => {
    const gate: GateDef = { type: "approval", message: "Approve?" };
    const result = await evaluateGate(gate, { runCommand: async () => ({ exitCode: 0, output: "" }) });
    expect(result).toEqual({ needsApproval: true, message: "Approve?" });
  });
});
