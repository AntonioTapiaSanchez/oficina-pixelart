import { randomBytes } from "crypto";
import type { WorkflowDef, WorkflowExecution, StepDef, StepExecution, StepStatus } from "@oficina/shared";
import { resolveVariables } from "./variable-resolver.js";

export class WorkflowRunner {
  private execution: WorkflowExecution;
  private workflow: WorkflowDef;
  // Accumulated step outputs: stepId → { outputName → value }
  private stepOutputs: Record<string, Record<string, string>> = {};

  constructor(workflow: WorkflowDef, variables: Record<string, string>) {
    this.workflow = workflow;
    this.execution = {
      id: randomBytes(8).toString("hex"),
      workflowName: workflow.name,
      status: "idle",
      variables: { ...workflow.variables, ...variables },
      steps: workflow.steps.map((s) => ({ stepId: s.id, status: "pending" as StepStatus })),
      startedAt: new Date().toISOString(),
    };
  }

  getExecution(): WorkflowExecution { return { ...this.execution, steps: this.execution.steps.map((s) => ({ ...s })) }; }
  getWorkflow(): WorkflowDef { return this.workflow; }
  start(): void { this.execution.status = "running"; }

  getStepOutput(stepId: string): string | undefined {
    return this.execution.steps.find((s) => s.stepId === stepId)?.output;
  }

  getReadySteps(): StepDef[] {
    return this.workflow.steps.filter((stepDef) => {
      const exec = this.execution.steps.find((s) => s.stepId === stepDef.id);
      if (!exec || exec.status !== "pending") return false;
      return (stepDef.depends_on || []).every((depId) => {
        const dep = this.execution.steps.find((s) => s.stepId === depId);
        return dep?.status === "completed";
      });
    });
  }

  getResolvedPrompt(stepDef: StepDef): string {
    return stepDef.prompt ? resolveVariables(stepDef.prompt, this.execution.variables, this.stepOutputs) : "";
  }

  getResolvedMessage(stepDef: StepDef): string {
    return stepDef.message ? resolveVariables(stepDef.message, this.execution.variables, this.stepOutputs) : "";
  }

  getStepOutputs(): Record<string, Record<string, string>> {
    return this.stepOutputs;
  }

  startStep(stepId: string): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (!step) return;
    step.status = "running";
    step.startedAt = new Date().toISOString();
    this.execution.currentStepId = stepId;
    if (this.execution.status === "idle") this.execution.status = "running";
  }

  setStepGateWaiting(stepId: string, message?: string): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (step) {
      step.status = "gate-waiting";
      if (message) step.gateMessage = message;
    }
  }

  completeStep(stepId: string, output: string, outputData?: Record<string, string>): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (!step) return;
    step.status = "completed";
    step.completedAt = new Date().toISOString();
    step.output = output;
    if (outputData) step.outputData = outputData;
    // Store step outputs for variable resolution in downstream steps
    if (outputData) {
      this.stepOutputs[stepId] = outputData;
    } else if (output) {
      this.stepOutputs[stepId] = { result: output };
    }
    const stepDef = this.workflow.steps.find((s) => s.id === stepId);
    if (stepDef?.output) this.execution.variables[stepDef.output] = output;
    if (this.execution.steps.every((s) => s.status === "completed" || s.status === "skipped")) {
      this.execution.status = "completed";
      this.execution.completedAt = new Date().toISOString();
    }
  }

  failStep(stepId: string, error: string, output?: string): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (!step) return;
    step.status = "failed";
    step.error = error;
    if (output) step.output = output;
    step.completedAt = new Date().toISOString();
    switch (this.workflow.on_failure.strategy) {
      case "abort":
        this.execution.status = "failed";
        this.execution.completedAt = new Date().toISOString();
        for (const s of this.execution.steps) { if (s.status === "pending") s.status = "skipped"; }
        break;
      case "pause": this.execution.status = "paused"; break;
      case "retry-step": step.status = "pending"; step.error = undefined; break;
    }
  }

  cancel(): void {
    this.execution.status = "cancelled";
    this.execution.completedAt = new Date().toISOString();
    for (const s of this.execution.steps) {
      if (s.status === "pending" || s.status === "running") s.status = "skipped";
    }
  }

  resume(): void {
    if (this.execution.status === "paused") this.execution.status = "running";
  }
}
