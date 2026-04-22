import { describe, it, expect } from "vitest";
import { WorkflowRunner } from "../../src/engine/workflow-runner.js";
import type { WorkflowDef } from "@oficina/shared";

function createSimpleWorkflow(): WorkflowDef {
  return {
    name: "Simple", description: "Two steps", trigger: "manual",
    steps: [
      { id: "step1", agent: "analyzer", prompt: "Analyze {{target}}", output: "result1" },
      { id: "step2", agent: "builder", prompt: "Build from {{result1}}", depends_on: ["step1"], gate: { type: "auto" } },
    ],
    variables: { target: "" },
    on_failure: { strategy: "pause", notify: true },
  };
}

describe("WorkflowRunner", () => {
  it("initializes correctly", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "auth" });
    const exec = runner.getExecution();
    expect(exec.status).toBe("idle");
    expect(exec.variables.target).toBe("auth");
    expect(exec.steps).toHaveLength(2);
  });

  it("getReadySteps returns steps with no pending deps", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "auth" });
    expect(runner.getReadySteps().map((s) => s.id)).toEqual(["step1"]);
  });

  it("completeStep advances and resolves variables", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "auth" });
    runner.startStep("step1");
    runner.completeStep("step1", "Analysis complete");
    expect(runner.getExecution().steps[0].status).toBe("completed");
    expect(runner.getExecution().variables.result1).toBe("Analysis complete");
    expect(runner.getReadySteps().map((s) => s.id)).toEqual(["step2"]);
  });

  it("failStep aborts when strategy is abort", () => {
    const wf = createSimpleWorkflow();
    wf.on_failure.strategy = "abort";
    const runner = new WorkflowRunner(wf, { target: "x" });
    runner.startStep("step1");
    runner.failStep("step1", "Crashed");
    expect(runner.getExecution().status).toBe("failed");
  });

  it("failStep pauses when strategy is pause", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "x" });
    runner.startStep("step1");
    runner.failStep("step1", "Crashed");
    expect(runner.getExecution().status).toBe("paused");
  });

  it("completes when all steps done", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "x" });
    runner.start();
    runner.startStep("step1");
    runner.completeStep("step1", "D1");
    runner.startStep("step2");
    runner.completeStep("step2", "D2");
    expect(runner.getExecution().status).toBe("completed");
  });
});
