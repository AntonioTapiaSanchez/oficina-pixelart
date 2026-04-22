export type GateType = "approval" | "test-pass" | "auto";
export type TriggerType = "manual" | "on-commit" | "on-file-change" | "scheduled";
export type FailureStrategy = "pause" | "retry-step" | "abort";
export type StepStatus = "pending" | "running" | "gate-waiting" | "completed" | "failed" | "skipped";
export type WorkflowStatus = "idle" | "running" | "paused" | "completed" | "failed" | "cancelled";

export interface GateDef {
  type: GateType;
  message?: string;
  command?: string;
}

export interface DataPort {
  name: string;
  description?: string;
}

export interface FileOverride {
  file: string;  // relative path from project root (e.g., "e2e/helpers.ts")
  mappings: Record<string, string>;  // variableInFile → workflowVariableKey (e.g., "TEST_PHONE" → "rechargePhone")
}

export interface StepDef {
  id: string;
  agent?: string;
  action?: string;
  prompt?: string;
  message?: string;
  command?: string;
  // HTTP Request step config
  httpRequest?: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
  };
  depends_on?: string[];
  timeout?: string;
  gate?: GateDef;
  output?: string;
  inputs?: DataPort[];
  outputs?: DataPort[];
  fileOverrides?: FileOverride[];  // Files to modify with workflow data before execution
  _meta?: {
    position?: { x: number; y: number };
    nodeType?: "agent" | "action" | "gate" | "data" | "http-request";
  };
}

export interface WorkflowDef {
  name: string;
  description: string;
  trigger: TriggerType;
  steps: StepDef[];
  variables: Record<string, string>;
  on_failure: {
    strategy: FailureStrategy;
    notify: boolean;
  };
  _meta?: {
    editorVersion?: number;
  };
}

export interface StepExecution {
  stepId: string;
  status: StepStatus;
  startedAt?: string;
  completedAt?: string;
  output?: string;
  error?: string;
  gateResponse?: "approved" | "rejected";
  gateMessage?: string;
  outputData?: Record<string, string>;
}

export interface WorkflowExecution {
  id: string;
  workflowName: string;
  status: WorkflowStatus;
  variables: Record<string, string>;
  steps: StepExecution[];
  startedAt: string;
  completedAt?: string;
  currentStepId?: string;
}

export interface WorkflowSummary {
  name: string;
  description: string;
  trigger: TriggerType;
  stepCount: number;
  variables: string[];
  filename: string;
  content?: string;
}
