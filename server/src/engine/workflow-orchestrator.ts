import { WorkflowRunner } from "./workflow-runner.js";
import { executeStep } from "./step-executor.js";
import { evaluateGate } from "./gate-evaluator.js";
import { createCommandRunner } from "./command-runner.js";
import { parseWorkflowFile } from "./workflow-parser.js";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import type { WorkflowDef, WorkflowExecution, StepDef } from "@oficina/shared";

export type BroadcastFn = (event: any) => void;
export type AgentLaunchFn = (agentType: string, prompt: string) => Promise<{
  success: boolean; result: string; error?: string;
}>;

const activeWorkflows = new Map<string, { runner: WorkflowRunner; projectPath: string }>();
const pendingGates = new Map<string, { executionId: string; stepId: string; resolve: (approved: boolean) => void }>();

export async function startWorkflow(
  projectPath: string, workflowFilename: string, variables: Record<string, string>,
  broadcast: BroadcastFn, launchAndWait: AgentLaunchFn,
): Promise<WorkflowExecution> {
  const filePath = join(projectPath, ".claude/oficina/workflows", workflowFilename);
  const workflow = await parseWorkflowFile(filePath);
  const runner = new WorkflowRunner(workflow, variables);
  const executionId = runner.getExecution().id;
  activeWorkflows.set(executionId, { runner, projectPath });
  runner.start();
  broadcast({ type: "workflow:started", executionId, workflowName: workflow.name });
  runWorkflowLoop(executionId, broadcast, launchAndWait).catch(() => {});
  return runner.getExecution();
}

async function runWorkflowLoop(executionId: string, broadcast: BroadcastFn, launchAndWait: AgentLaunchFn): Promise<void> {
  const entry = activeWorkflows.get(executionId);
  if (!entry) return;
  const { runner, projectPath } = entry;
  const workflow = runner.getWorkflow();
  const cmdRunner = createCommandRunner(projectPath);

  while (true) {
    const exec = runner.getExecution();
    if (exec.status !== "running") break;

    const readySteps = runner.getReadySteps();
    if (readySteps.length === 0) {
      if (exec.steps.every((s) => s.status === "completed" || s.status === "skipped" || s.status === "failed")) break;
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }

    // Execute all ready steps in parallel — they have no dependencies between them
    console.log(`[workflow] Dispatching ${readySteps.length} step(s) in parallel: ${readySteps.map(s => s.id).join(", ")}`);
    const stepPromises = readySteps.map((stepDef) =>
      runSingleStep(stepDef, { executionId, runner, projectPath, workflow, cmdRunner, broadcast, launchAndWait })
    );
    const results = await Promise.allSettled(stepPromises);

    // Check if any step triggered an abort
    const shouldAbort = workflow.on_failure.strategy === "abort" &&
      results.some((r) => r.status === "rejected" || (r.status === "fulfilled" && r.value === "abort"));
    if (shouldAbort) break;
  }

  const finalExec = runner.getExecution();
  if (finalExec.status === "completed") broadcast({ type: "workflow:completed", executionId });
  await saveExecutionHistory(projectPath, finalExec);
  activeWorkflows.delete(executionId);
}

interface StepContext {
  executionId: string;
  runner: WorkflowRunner;
  projectPath: string;
  workflow: WorkflowDef;
  cmdRunner: ReturnType<typeof createCommandRunner>;
  broadcast: BroadcastFn;
  launchAndWait: AgentLaunchFn;
}

// Returns "abort" if the caller should stop the workflow, void otherwise
async function runSingleStep(stepDef: StepDef, ctx: StepContext): Promise<"abort" | void> {
  const { executionId, runner, projectPath, workflow, cmdRunner, broadcast, launchAndWait } = ctx;

  runner.startStep(stepDef.id);
  broadcast({ type: "workflow:step-started", executionId, stepId: stepDef.id });

  // Data nodes auto-complete with workflow variables as their output
  if (stepDef._meta?.nodeType === "data") {
    const outputData = { ...runner.getExecution().variables };
    runner.completeStep(stepDef.id, JSON.stringify(outputData), outputData);
    broadcast({ type: "workflow:step-completed", executionId, stepId: stepDef.id, status: "completed", output: runner.getStepOutput(stepDef.id), hasAgent: !!stepDef.agent });
    broadcast({ type: "workflow:step-data", executionId, stepId: stepDef.id, data: outputData } as any);
    return;
  }

  // Gate-only nodes (no agent/action/httpRequest) auto-complete after gate evaluation
  if (stepDef.gate && !stepDef.agent && !stepDef.action && !stepDef.httpRequest) {
    const gateResult = await evaluateGate(stepDef.gate, cmdRunner);
    if ("needsApproval" in gateResult) {
      const resolvedMsg = runner.getResolvedMessage(stepDef) || gateResult.message;
      runner.setStepGateWaiting(stepDef.id, resolvedMsg);
      broadcast({ type: "workflow:gate-waiting", executionId, stepId: stepDef.id, gateType: stepDef.gate.type, message: resolvedMsg });
      const approved = await waitForGateApproval(executionId, stepDef.id);
      if (approved) {
        runner.completeStep(stepDef.id, "approved");
        broadcast({ type: "workflow:step-completed", executionId, stepId: stepDef.id, status: "completed", output: runner.getStepOutput(stepDef.id), hasAgent: !!stepDef.agent });
      } else {
        runner.failStep(stepDef.id, "Gate rejected by user");
        broadcast({ type: "workflow:failed", executionId, stepId: stepDef.id, error: "Gate rejected" });
      }
    } else if (!gateResult.passed) {
      runner.failStep(stepDef.id, `Gate failed: ${gateResult.output}`);
      broadcast({ type: "workflow:failed", executionId, stepId: stepDef.id, error: gateResult.output || "Gate failed" });
    } else {
      runner.completeStep(stepDef.id, "auto-passed");
      broadcast({ type: "workflow:step-completed", executionId, stepId: stepDef.id, status: "completed", output: runner.getStepOutput(stepDef.id), hasAgent: !!stepDef.agent });
    }
    return;
  }

  const resolvedStep: StepDef = {
    ...stepDef,
    prompt: runner.getResolvedPrompt(stepDef),
    message: runner.getResolvedMessage(stepDef),
  };

  console.log(`[workflow] Executing step "${stepDef.id}" — agent: ${!!stepDef.agent}, action: ${!!stepDef.action}, httpRequest: ${!!stepDef.httpRequest}`);

  const result = await executeStep(resolvedStep, {
    projectPath, launchAndWait, runCommand: cmdRunner.runCommand,
    workflowData: runner.getStepOutputs(),
  });

  console.log(`[workflow] Step "${stepDef.id}" result — success: ${result.success}, output length: ${result.output?.length || 0}, error: ${result.error || 'none'}`);

  if (!result.success) {
    runner.failStep(stepDef.id, result.error || "Step failed", result.output);
    broadcast({ type: "workflow:failed", executionId, stepId: stepDef.id, error: result.error || "Step failed", output: result.output, hasAgent: !!stepDef.agent });
    if (workflow.on_failure.strategy === "abort") return "abort";
    return;
  }

  if (stepDef.gate) {
    const gateResult = await evaluateGate(stepDef.gate, cmdRunner);

    if ("needsApproval" in gateResult) {
      const resolvedMsg2 = runner.getResolvedMessage(stepDef) || gateResult.message;
      runner.setStepGateWaiting(stepDef.id, resolvedMsg2);
      broadcast({ type: "workflow:gate-waiting", executionId, stepId: stepDef.id, gateType: stepDef.gate.type, message: resolvedMsg2 });
      const approved = await waitForGateApproval(executionId, stepDef.id);
      if (approved) {
        const pd = parseStepOutput(result.output);
        runner.completeStep(stepDef.id, result.output, pd);
        broadcast({ type: "workflow:step-completed", executionId, stepId: stepDef.id, status: "completed", output: runner.getStepOutput(stepDef.id), hasAgent: !!stepDef.agent });
        if (Object.keys(pd).length > 0) broadcast({ type: "workflow:step-data", executionId, stepId: stepDef.id, data: pd } as any);
      } else {
        runner.failStep(stepDef.id, "Gate rejected by user");
        broadcast({ type: "workflow:failed", executionId, stepId: stepDef.id, error: "Gate rejected" });
      }
    } else if (!gateResult.passed) {
      runner.failStep(stepDef.id, `Gate failed: ${gateResult.output}`);
      broadcast({ type: "workflow:failed", executionId, stepId: stepDef.id, error: gateResult.output || "Gate failed" });
    } else {
      const pd = parseStepOutput(result.output);
      runner.completeStep(stepDef.id, result.output, pd);
      broadcast({ type: "workflow:step-completed", executionId, stepId: stepDef.id, status: "completed", output: runner.getStepOutput(stepDef.id), hasAgent: !!stepDef.agent });
      if (Object.keys(pd).length > 0) broadcast({ type: "workflow:step-data", executionId, stepId: stepDef.id, data: pd } as any);
    }
  } else {
    const parsedData = parseStepOutput(result.output);
    runner.completeStep(stepDef.id, result.output, parsedData);
    broadcast({ type: "workflow:step-completed", executionId, stepId: stepDef.id, status: "completed", output: runner.getStepOutput(stepDef.id), hasAgent: !!stepDef.agent });
    if (Object.keys(parsedData).length > 0) {
      broadcast({ type: "workflow:step-data", executionId, stepId: stepDef.id, data: parsedData } as any);
    }
  }
}

function parseStepOutput(output: string | undefined): Record<string, string> {
  if (!output) return {};
  // Try to extract JSON from ```json blocks
  const jsonMatch = output.match(/```json\s*([\s\S]*?)\s*```/);
  if (jsonMatch) {
    try {
      return JSON.parse(jsonMatch[1]);
    } catch { /* fallback below */ }
  }
  // Fallback: store entire output as "result"
  return { result: output.slice(0, 4000) };
}

function waitForGateApproval(executionId: string, stepId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const key = `${executionId}:${stepId}`;
    pendingGates.set(key, { executionId, stepId, resolve });
    setTimeout(() => {
      if (pendingGates.has(key)) { pendingGates.delete(key); resolve(false); }
    }, 24 * 60 * 60 * 1000);
  });
}

export function resolveGate(executionId: string, stepId: string, approved: boolean): boolean {
  const key = `${executionId}:${stepId}`;
  const gate = pendingGates.get(key);
  if (!gate) return false;
  gate.resolve(approved);
  pendingGates.delete(key);
  return true;
}

export function getActiveWorkflows(): WorkflowExecution[] {
  return Array.from(activeWorkflows.values()).map(({ runner }) => runner.getExecution());
}

export function getWorkflowExecution(executionId: string): WorkflowExecution | null {
  const entry = activeWorkflows.get(executionId);
  return entry ? entry.runner.getExecution() : null;
}

export function cancelWorkflow(executionId: string): boolean {
  const entry = activeWorkflows.get(executionId);
  if (!entry) return false;
  entry.runner.cancel();
  return true;
}

async function saveExecutionHistory(projectPath: string, execution: WorkflowExecution): Promise<void> {
  const historyDir = join(projectPath, ".claude/oficina/workflows/_history");
  await mkdir(historyDir, { recursive: true });
  const date = new Date().toISOString().split("T")[0];
  const filename = `${date}-${execution.workflowName.replace(/\s+/g, "-").toLowerCase()}-${execution.id.slice(0, 8)}.json`;
  await writeFile(join(historyDir, filename), JSON.stringify(execution, null, 2));
}
