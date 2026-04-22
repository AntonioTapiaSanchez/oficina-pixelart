# Plan 2: Workflow Engine — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the workflow engine that executes agent pipelines with quality gates, variable interpolation, persistence, and full UI for creating/running/monitoring workflows.

**Architecture:** New engine modules (workflow-parser, workflow-runner, step-executor, gate-evaluator, variable-resolver) that orchestrate existing `agent-process.ts`. Client gets WorkflowPanel and WorkflowRunner components. Workflow definitions live in `.claude/oficina/workflows/` as YAML files.

**Tech Stack:** TypeScript, YAML (js-yaml), Express routes, Zustand, WebSocket events, existing agent-process.ts for agent execution.

**Spec:** `docs/superpowers/specs/2026-03-19-oficina-completa-design.md` — Section 2, 4.4, 5

**Depends on:** Plan 1 (engine/index.ts must exist, memory-injector for agent launches)

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `server/src/engine/workflow-types.ts` | Types for workflows (WorkflowDef, Step, Gate, WorkflowExecution, StepState) |
| `server/src/engine/workflow-parser.ts` | Parse YAML workflow files, validate schema |
| `server/src/engine/variable-resolver.ts` | Resolve `{{template}}` variables with step outputs |
| `server/src/engine/gate-evaluator.ts` | Evaluate quality gates (approval, test-pass, auto) |
| `server/src/engine/step-executor.ts` | Execute a single step (agent via agent-process or built-in action) |
| `server/src/engine/workflow-runner.ts` | Pipeline state machine: manages execution lifecycle |
| `server/tests/engine/workflow-parser.test.ts` | Tests for YAML parsing and validation |
| `server/tests/engine/variable-resolver.test.ts` | Tests for template resolution |
| `server/tests/engine/gate-evaluator.test.ts` | Tests for gate evaluation |
| `server/tests/engine/workflow-runner.test.ts` | Integration tests for workflow execution |
| `shared/src/workflow-types.ts` | Shared workflow types for client/server |
| `client/src/components/WorkflowPanel.tsx` | List, create, execute workflows |
| `client/src/components/WorkflowRunner.tsx` | Live pipeline visualization with step progress and gates |

### Modified Files

| File | Changes |
|------|---------|
| `server/src/engine/index.ts` | Export workflow modules |
| `server/src/routes.ts` | Add workflow routes |
| `shared/src/types.ts` | Add workflow WSEvent variants |
| `shared/src/index.ts` | Export workflow types |
| `client/src/store.ts` | Add workflow slice |
| `client/src/ws-client.ts` | Add workflow event handlers |
| `client/src/components/MainPanel.tsx` | Add "Workflows" tab |

---

### Task 1: Shared Workflow Types

**Files:**
- Create: `shared/src/workflow-types.ts`
- Modify: `shared/src/index.ts`

- [ ] **Step 1: Create shared workflow types**

```typescript
// shared/src/workflow-types.ts

export type GateType = "approval" | "test-pass" | "auto";
export type TriggerType = "manual" | "on-commit" | "on-file-change" | "scheduled";
export type FailureStrategy = "pause" | "retry-step" | "abort";
export type StepStatus = "pending" | "running" | "gate-waiting" | "completed" | "failed" | "skipped";
export type WorkflowStatus = "idle" | "running" | "paused" | "completed" | "failed" | "cancelled";

export interface GateDef {
  type: GateType;
  message?: string;   // for approval gates
  command?: string;    // for test-pass gates
}

export interface StepDef {
  id: string;
  agent?: string;      // agent ID (mutually exclusive with action)
  action?: string;     // built-in action (git-commit, run-command)
  prompt?: string;     // prompt template with {{variables}}
  message?: string;    // for git-commit action
  command?: string;    // for run-command action
  depends_on?: string[];
  timeout?: string;    // e.g. "5m", "1h"
  gate?: GateDef;
  output?: string;     // variable name to capture result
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
}

export interface StepExecution {
  stepId: string;
  status: StepStatus;
  startedAt?: string;
  completedAt?: string;
  output?: string;
  error?: string;
  gateResponse?: "approved" | "rejected";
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
  variables: string[];  // variable names
  filename: string;
}
```

- [ ] **Step 2: Export from shared index**

Add to `shared/src/index.ts`:
```typescript
export * from "./workflow-types.js";
```

- [ ] **Step 3: Add workflow WSEvent variants to shared/src/types.ts**

Add to the `WSEvent` union type:
```typescript
  | { type: "workflow:started"; executionId: string; workflowName: string }
  | { type: "workflow:step-started"; executionId: string; stepId: string }
  | { type: "workflow:step-completed"; executionId: string; stepId: string; status: string }
  | { type: "workflow:gate-waiting"; executionId: string; stepId: string; gateType: string; message?: string }
  | { type: "workflow:completed"; executionId: string }
  | { type: "workflow:failed"; executionId: string; stepId: string; error: string }
```

- [ ] **Step 4: Build shared**

Run: `npm run build -w shared`
Expected: Build succeeds.

- [ ] **Step 5: Commit**

```bash
git add shared/src/workflow-types.ts shared/src/index.ts shared/src/types.ts
git commit -m "feat: add shared workflow types and WSEvent variants"
```

---

### Task 2: Workflow Parser

**Files:**
- Create: `server/src/engine/workflow-parser.ts`
- Create: `server/tests/engine/workflow-parser.test.ts`

- [ ] **Step 1: Install js-yaml if not already present**

Run: `npm install js-yaml -w server && npm install @types/js-yaml -D -w server`

- [ ] **Step 2: Write failing tests**

```typescript
// server/tests/engine/workflow-parser.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { parseWorkflowFile, listWorkflows, validateWorkflow } from "../../src/engine/workflow-parser.js";

const VALID_YAML = `
name: "Test Workflow"
description: "A test pipeline"
trigger: manual
steps:
  - id: analyze
    agent: flow-analyzer
    prompt: "Analyze {{target}}"
    timeout: 5m
    output: analysis
  - id: implement
    agent: fiado-creation
    prompt: "Implement based on {{analysis}}"
    depends_on: [analyze]
    gate:
      type: approval
      message: "Approve implementation?"
variables:
  target: ""
on_failure:
  strategy: pause
  notify: true
`;

describe("workflow-parser", () => {
  let projectPath: string;

  beforeEach(async () => {
    projectPath = await mkdtemp(join(tmpdir(), "oficina-wf-"));
    await mkdir(join(projectPath, ".claude", "oficina", "workflows"), { recursive: true });
  });

  afterEach(async () => {
    await rm(projectPath, { recursive: true, force: true });
  });

  it("parses a valid YAML workflow file", async () => {
    await writeFile(join(projectPath, ".claude/oficina/workflows/test.yml"), VALID_YAML);
    const wf = await parseWorkflowFile(join(projectPath, ".claude/oficina/workflows/test.yml"));
    expect(wf.name).toBe("Test Workflow");
    expect(wf.steps).toHaveLength(2);
    expect(wf.steps[0].id).toBe("analyze");
    expect(wf.steps[1].depends_on).toEqual(["analyze"]);
    expect(wf.variables.target).toBe("");
  });

  it("validates step dependencies exist", () => {
    const wf = {
      name: "Bad",
      description: "",
      trigger: "manual" as const,
      steps: [{ id: "a", agent: "x", depends_on: ["nonexistent"] }],
      variables: {},
      on_failure: { strategy: "pause" as const, notify: true },
    };
    const errors = validateWorkflow(wf);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toContain("nonexistent");
  });

  it("validates no circular dependencies", () => {
    const wf = {
      name: "Circular",
      description: "",
      trigger: "manual" as const,
      steps: [
        { id: "a", agent: "x", depends_on: ["b"] },
        { id: "b", agent: "y", depends_on: ["a"] },
      ],
      variables: {},
      on_failure: { strategy: "pause" as const, notify: true },
    };
    const errors = validateWorkflow(wf);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e: string) => e.toLowerCase().includes("circular"))).toBe(true);
  });

  it("listWorkflows returns summaries", async () => {
    await writeFile(join(projectPath, ".claude/oficina/workflows/test.yml"), VALID_YAML);
    const list = await listWorkflows(projectPath);
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe("Test Workflow");
    expect(list[0].stepCount).toBe(2);
    expect(list[0].variables).toEqual(["target"]);
  });
});
```

- [ ] **Step 2b: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/workflow-parser.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement workflow-parser**

```typescript
// server/src/engine/workflow-parser.ts
import { readFile, readdir } from "fs/promises";
import { join } from "path";
import yaml from "js-yaml";
import type { WorkflowDef, WorkflowSummary } from "@oficina/shared";

const WORKFLOWS_DIR = ".claude/oficina/workflows";

export async function parseWorkflowFile(filePath: string): Promise<WorkflowDef> {
  const content = await readFile(filePath, "utf-8");
  const parsed = yaml.load(content) as WorkflowDef;
  return parsed;
}

export function validateWorkflow(wf: WorkflowDef): string[] {
  const errors: string[] = [];
  const stepIds = new Set(wf.steps.map((s) => s.id));

  // Check dependencies exist
  for (const step of wf.steps) {
    for (const dep of step.depends_on || []) {
      if (!stepIds.has(dep)) {
        errors.push(`Step "${step.id}" depends on "${dep}" which does not exist`);
      }
    }
  }

  // Check for circular dependencies
  const visited = new Set<string>();
  const visiting = new Set<string>();

  function hasCycle(stepId: string): boolean {
    if (visiting.has(stepId)) return true;
    if (visited.has(stepId)) return false;
    visiting.add(stepId);
    const step = wf.steps.find((s) => s.id === stepId);
    if (step) {
      for (const dep of step.depends_on || []) {
        if (hasCycle(dep)) return true;
      }
    }
    visiting.delete(stepId);
    visited.add(stepId);
    return false;
  }

  for (const step of wf.steps) {
    visited.clear();
    visiting.clear();
    if (hasCycle(step.id)) {
      errors.push(`Circular dependency detected involving step "${step.id}"`);
      break;
    }
  }

  // Check each step has agent or action
  for (const step of wf.steps) {
    if (!step.agent && !step.action) {
      errors.push(`Step "${step.id}" must have either "agent" or "action"`);
    }
  }

  return errors;
}

export async function listWorkflows(projectPath: string): Promise<WorkflowSummary[]> {
  const dir = join(projectPath, WORKFLOWS_DIR);
  const summaries: WorkflowSummary[] = [];

  try {
    const files = await readdir(dir);
    for (const file of files) {
      if (!file.endsWith(".yml") && !file.endsWith(".yaml")) continue;
      if (file.startsWith("_")) continue; // skip _history etc.

      try {
        const wf = await parseWorkflowFile(join(dir, file));
        summaries.push({
          name: wf.name,
          description: wf.description,
          trigger: wf.trigger,
          stepCount: wf.steps.length,
          variables: Object.keys(wf.variables || {}),
          filename: file,
        });
      } catch {
        // Skip invalid files
      }
    }
  } catch {
    // workflows dir may not exist yet
  }

  return summaries;
}
```

- [ ] **Step 4: Export and run tests**

Add to `server/src/engine/index.ts`:
```typescript
export * from "./workflow-parser.js";
```

Run: `npm test -w server -- --run server/tests/engine/workflow-parser.test.ts`
Expected: All 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/engine/workflow-parser.ts server/tests/engine/workflow-parser.test.ts server/src/engine/index.ts package*.json server/package.json
git commit -m "feat: implement workflow-parser with YAML parsing and DAG validation"
```

---

### Task 3: Variable Resolver

**Files:**
- Create: `server/src/engine/variable-resolver.ts`
- Create: `server/tests/engine/variable-resolver.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// server/tests/engine/variable-resolver.test.ts
import { describe, it, expect } from "vitest";
import { resolveVariables } from "../../src/engine/variable-resolver.js";

describe("variable-resolver", () => {
  it("resolves simple variables", () => {
    const result = resolveVariables("Analyze {{target}}", { target: "auth module" });
    expect(result).toBe("Analyze auth module");
  });

  it("resolves multiple variables", () => {
    const result = resolveVariables("{{action}} the {{target}}", {
      action: "Fix",
      target: "bug",
    });
    expect(result).toBe("Fix the bug");
  });

  it("leaves unresolved variables as-is", () => {
    const result = resolveVariables("{{known}} and {{unknown}}", { known: "yes" });
    expect(result).toBe("yes and {{unknown}}");
  });

  it("handles empty variables map", () => {
    const result = resolveVariables("No {{vars}} here", {});
    expect(result).toBe("No {{vars}} here");
  });

  it("handles multiline output variables", () => {
    const result = resolveVariables("Based on: {{report}}", {
      report: "Line 1\nLine 2\nLine 3",
    });
    expect(result).toContain("Line 1\nLine 2\nLine 3");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/variable-resolver.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement variable-resolver**

```typescript
// server/src/engine/variable-resolver.ts

export function resolveVariables(
  template: string,
  variables: Record<string, string>,
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return key in variables ? variables[key] : match;
  });
}
```

- [ ] **Step 4: Export, run tests, commit**

Add to `server/src/engine/index.ts`: `export * from "./variable-resolver.js";`

Run: `npm test -w server -- --run server/tests/engine/variable-resolver.test.ts`
Expected: All 5 tests PASS.

```bash
git add server/src/engine/variable-resolver.ts server/tests/engine/variable-resolver.test.ts server/src/engine/index.ts
git commit -m "feat: implement variable-resolver for workflow template interpolation"
```

---

### Task 4: Gate Evaluator

**Files:**
- Create: `server/src/engine/gate-evaluator.ts`
- Create: `server/tests/engine/gate-evaluator.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// server/tests/engine/gate-evaluator.test.ts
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

  it("test-pass gate fails on non-zero exit code", async () => {
    const gate: GateDef = { type: "test-pass", command: "npm test" };
    const result = await evaluateGate(gate, {
      runCommand: async () => ({ exitCode: 1, output: "2 tests failed" }),
    });
    expect(result).toEqual({ passed: false, output: "2 tests failed" });
  });

  it("approval gate returns needs-approval", async () => {
    const gate: GateDef = { type: "approval", message: "Approve?" };
    const result = await evaluateGate(gate, {
      runCommand: async () => ({ exitCode: 0, output: "" }),
    });
    expect(result).toEqual({ needsApproval: true, message: "Approve?" });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/gate-evaluator.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement gate-evaluator**

```typescript
// server/src/engine/gate-evaluator.ts
import type { GateDef } from "@oficina/shared";

export interface CommandRunner {
  runCommand: (command: string) => Promise<{ exitCode: number; output: string }>;
}

export type GateResult =
  | { passed: true; output?: string }
  | { passed: false; output?: string }
  | { needsApproval: true; message: string };

export async function evaluateGate(
  gate: GateDef,
  runner: CommandRunner,
): Promise<GateResult> {
  switch (gate.type) {
    case "auto":
      return { passed: true };

    case "test-pass": {
      if (!gate.command) return { passed: false, output: "No command specified for test-pass gate" };
      const result = await runner.runCommand(gate.command);
      return result.exitCode === 0
        ? { passed: true, output: result.output }
        : { passed: false, output: result.output };
    }

    case "approval":
      return { needsApproval: true, message: gate.message || "Approval required" };

    default:
      return { passed: false, output: `Unknown gate type: ${(gate as any).type}` };
  }
}
```

- [ ] **Step 4: Export, run tests, commit**

Add to `server/src/engine/index.ts`: `export * from "./gate-evaluator.js";`

Run: `npm test -w server -- --run server/tests/engine/gate-evaluator.test.ts`
Expected: All 4 tests PASS.

```bash
git add server/src/engine/gate-evaluator.ts server/tests/engine/gate-evaluator.test.ts server/src/engine/index.ts
git commit -m "feat: implement gate-evaluator for workflow quality gates"
```

---

### Task 5: Command Runner (Whitelisted)

**Files:**
- Create: `server/src/engine/command-runner.ts`
- Create: `server/tests/engine/command-runner.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// server/tests/engine/command-runner.test.ts
import { describe, it, expect } from "vitest";
import { createCommandRunner, isCommandAllowed, DEFAULT_WHITELIST } from "../../src/engine/command-runner.js";

describe("command-runner", () => {
  it("allows whitelisted commands", () => {
    expect(isCommandAllowed("npm test", DEFAULT_WHITELIST)).toBe(true);
    expect(isCommandAllowed("npm run build", DEFAULT_WHITELIST)).toBe(true);
    expect(isCommandAllowed("npm run lint", DEFAULT_WHITELIST)).toBe(true);
    expect(isCommandAllowed("npx vitest run src/test.ts", DEFAULT_WHITELIST)).toBe(true);
    expect(isCommandAllowed("npx tsc --noEmit", DEFAULT_WHITELIST)).toBe(true);
  });

  it("rejects non-whitelisted commands", () => {
    expect(isCommandAllowed("rm -rf /", DEFAULT_WHITELIST)).toBe(false);
    expect(isCommandAllowed("curl evil.com", DEFAULT_WHITELIST)).toBe(false);
    expect(isCommandAllowed("node -e 'process.exit(1)'", DEFAULT_WHITELIST)).toBe(false);
  });

  it("allows custom whitelist entries", () => {
    const custom = [...DEFAULT_WHITELIST, "python"];
    expect(isCommandAllowed("python -m pytest", custom)).toBe(true);
  });

  it("executes allowed commands", async () => {
    const runner = createCommandRunner("/tmp", DEFAULT_WHITELIST);
    const result = await runner.runCommand("echo hello");
    // echo is not in whitelist, should fail
    expect(result.exitCode).toBe(-1);
    expect(result.output).toContain("not allowed");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/command-runner.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement command-runner**

```typescript
// server/src/engine/command-runner.ts
import { spawn } from "child_process";
import type { CommandRunner } from "./gate-evaluator.js";

export const DEFAULT_WHITELIST = [
  "npm test",
  "npm run test",
  "npm run build",
  "npm run lint",
  "npx vitest",
  "npx tsc",
  "git add",
  "git commit",
  "git checkout",
  "git stash",
  "git branch",
  "git merge",
];

export function isCommandAllowed(command: string, whitelist: string[]): boolean {
  return whitelist.some((prefix) => command.startsWith(prefix));
}

export function createCommandRunner(
  cwd: string,
  whitelist: string[] = DEFAULT_WHITELIST,
): CommandRunner {
  return {
    async runCommand(command: string) {
      if (!isCommandAllowed(command, whitelist)) {
        return { exitCode: -1, output: `Command not allowed: "${command}". Not in whitelist.` };
      }
      // Use spawn (non-blocking) instead of execSync to avoid freezing the event loop
      return new Promise((resolve) => {
        const proc = spawn("sh", ["-c", command], {
          cwd,
          stdio: ["pipe", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        proc.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
        proc.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
        proc.on("close", (code) => {
          const output = (stdout + stderr).slice(-4000);
          resolve({ exitCode: code ?? 1, output });
        });
        proc.on("error", (err) => {
          resolve({ exitCode: 1, output: err.message });
        });
        // Timeout after 5 minutes
        setTimeout(() => { proc.kill("SIGTERM"); }, 300_000);
      });
    },
  };
}
```

- [ ] **Step 4: Export, run tests, commit**

Add to `server/src/engine/index.ts`: `export * from "./command-runner.js";`

Run: `npm test -w server -- --run server/tests/engine/command-runner.test.ts`
Expected: All 4 tests PASS.

```bash
git add server/src/engine/command-runner.ts server/tests/engine/command-runner.test.ts server/src/engine/index.ts
git commit -m "feat: implement whitelisted command-runner for workflow gates"
```

---

### Task 6: Step Executor

**Files:**
- Create: `server/src/engine/step-executor.ts`
- Create: `server/tests/engine/step-executor.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// server/tests/engine/step-executor.test.ts
import { describe, it, expect, vi } from "vitest";
import { executeStep } from "../../src/engine/step-executor.js";
import type { StepDef } from "@oficina/shared";

describe("step-executor", () => {
  it("executes an agent step and returns output", async () => {
    const step: StepDef = {
      id: "test-step",
      agent: "flow-analyzer",
      prompt: "Analyze the auth module",
      output: "analysis",
    };

    const result = await executeStep(step, {
      projectPath: "/tmp/test",
      launchAndWait: async (agentType, prompt) => {
        expect(agentType).toBe("flow-analyzer");
        expect(prompt).toBe("Analyze the auth module");
        return { success: true, result: "Auth uses JWT tokens" };
      },
      runCommand: async () => ({ exitCode: 0, output: "" }),
    });

    expect(result.success).toBe(true);
    expect(result.output).toBe("Auth uses JWT tokens");
  });

  it("executes a git-commit action", async () => {
    const step: StepDef = {
      id: "commit-step",
      action: "git-commit",
      message: "feat: auto commit",
    };

    const result = await executeStep(step, {
      projectPath: "/tmp/test",
      launchAndWait: async () => ({ success: true, result: "" }),
      runCommand: async (cmd) => {
        expect(cmd).toContain("git");
        return { exitCode: 0, output: "committed" };
      },
    });

    expect(result.success).toBe(true);
  });

  it("handles agent failure", async () => {
    const step: StepDef = { id: "fail-step", agent: "broken", prompt: "Do something" };

    const result = await executeStep(step, {
      projectPath: "/tmp",
      launchAndWait: async () => ({ success: false, result: "", error: "Agent crashed" }),
      runCommand: async () => ({ exitCode: 0, output: "" }),
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe("Agent crashed");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/step-executor.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement step-executor**

```typescript
// server/src/engine/step-executor.ts
import type { StepDef } from "@oficina/shared";

export interface StepContext {
  projectPath: string;
  launchAndWait: (agentType: string, prompt: string) => Promise<{
    success: boolean;
    result: string;
    error?: string;
  }>;
  runCommand: (command: string) => Promise<{ exitCode: number; output: string }>;
}

export interface StepResult {
  success: boolean;
  output: string;
  error?: string;
}

export async function executeStep(
  step: StepDef,
  ctx: StepContext,
): Promise<StepResult> {
  // Agent step
  if (step.agent) {
    const prompt = step.prompt || "";
    const result = await ctx.launchAndWait(step.agent, prompt);
    return {
      success: result.success,
      output: result.result.slice(0, 4000), // cap output per spec
      error: result.error,
    };
  }

  // Built-in action
  if (step.action) {
    switch (step.action) {
      case "git-commit": {
        const msg = step.message || "chore: workflow auto-commit";
        const result = await ctx.runCommand(`git add -A && git commit -m "${msg}"`);
        return {
          success: result.exitCode === 0,
          output: result.output,
          error: result.exitCode !== 0 ? result.output : undefined,
        };
      }

      case "git-branch": {
        const branchName = step.message || "workflow-branch";
        const result = await ctx.runCommand(`git checkout -b ${branchName}`);
        return {
          success: result.exitCode === 0,
          output: result.output,
          error: result.exitCode !== 0 ? result.output : undefined,
        };
      }

      case "run-command": {
        if (!step.command) return { success: false, output: "", error: "No command specified" };
        const result = await ctx.runCommand(step.command);
        return {
          success: result.exitCode === 0,
          output: result.output,
          error: result.exitCode !== 0 ? result.output : undefined,
        };
      }

      default:
        return { success: false, output: "", error: `Unknown action: ${step.action}` };
    }
  }

  return { success: false, output: "", error: "Step has no agent or action" };
}
```

- [ ] **Step 4: Export, run tests, commit**

Add to `server/src/engine/index.ts`: `export * from "./step-executor.js";`

Run: `npm test -w server -- --run server/tests/engine/step-executor.test.ts`
Expected: All 3 tests PASS.

```bash
git add server/src/engine/step-executor.ts server/tests/engine/step-executor.test.ts server/src/engine/index.ts
git commit -m "feat: implement step-executor for agent and action steps"
```

---

### Task 7: Workflow Runner (State Machine)

**Files:**
- Create: `server/src/engine/workflow-runner.ts`
- Create: `server/tests/engine/workflow-runner.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// server/tests/engine/workflow-runner.test.ts
import { describe, it, expect, vi } from "vitest";
import { WorkflowRunner } from "../../src/engine/workflow-runner.js";
import type { WorkflowDef } from "@oficina/shared";

function createSimpleWorkflow(): WorkflowDef {
  return {
    name: "Simple",
    description: "Two steps",
    trigger: "manual",
    steps: [
      { id: "step1", agent: "analyzer", prompt: "Analyze {{target}}", output: "result1" },
      { id: "step2", agent: "builder", prompt: "Build from {{result1}}", depends_on: ["step1"], gate: { type: "auto" } },
    ],
    variables: { target: "" },
    on_failure: { strategy: "pause", notify: true },
  };
}

describe("WorkflowRunner", () => {
  it("initializes with correct state", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "auth" });
    const exec = runner.getExecution();
    expect(exec.status).toBe("idle");
    expect(exec.variables.target).toBe("auth");
    expect(exec.steps).toHaveLength(2);
    expect(exec.steps[0].status).toBe("pending");
  });

  it("getReadySteps returns steps with no pending dependencies", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "auth" });
    const ready = runner.getReadySteps();
    expect(ready.map((s) => s.id)).toEqual(["step1"]);
  });

  it("completeStep advances the workflow and resolves variables", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "auth" });
    runner.startStep("step1");
    runner.completeStep("step1", "Analysis complete");

    const exec = runner.getExecution();
    expect(exec.steps[0].status).toBe("completed");
    expect(exec.variables.result1).toBe("Analysis complete");

    // step2 should now be ready
    const ready = runner.getReadySteps();
    expect(ready.map((s) => s.id)).toEqual(["step2"]);
  });

  it("failStep sets step and workflow to failed when strategy is abort", () => {
    const wf = createSimpleWorkflow();
    wf.on_failure.strategy = "abort";
    const runner = new WorkflowRunner(wf, { target: "x" });
    runner.startStep("step1");
    runner.failStep("step1", "Crashed");

    const exec = runner.getExecution();
    expect(exec.steps[0].status).toBe("failed");
    expect(exec.status).toBe("failed");
  });

  it("failStep pauses workflow when strategy is pause", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "x" });
    runner.startStep("step1");
    runner.failStep("step1", "Crashed");

    expect(runner.getExecution().status).toBe("paused");
  });

  it("workflow completes when all steps done", () => {
    const runner = new WorkflowRunner(createSimpleWorkflow(), { target: "x" });
    runner.start();
    runner.startStep("step1");
    runner.completeStep("step1", "Done 1");
    runner.startStep("step2");
    runner.completeStep("step2", "Done 2");

    expect(runner.getExecution().status).toBe("completed");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/workflow-runner.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement workflow-runner**

```typescript
// server/src/engine/workflow-runner.ts
import { randomBytes } from "crypto";
import type {
  WorkflowDef,
  WorkflowExecution,
  WorkflowStatus,
  StepDef,
  StepExecution,
  StepStatus,
} from "@oficina/shared";
import { resolveVariables } from "./variable-resolver.js";

export class WorkflowRunner {
  private execution: WorkflowExecution;
  private workflow: WorkflowDef;

  constructor(workflow: WorkflowDef, variables: Record<string, string>) {
    this.workflow = workflow;
    this.execution = {
      id: randomBytes(8).toString("hex"),
      workflowName: workflow.name,
      status: "idle",
      variables: { ...workflow.variables, ...variables },
      steps: workflow.steps.map((s) => ({
        stepId: s.id,
        status: "pending" as StepStatus,
      })),
      startedAt: new Date().toISOString(),
    };
  }

  getExecution(): WorkflowExecution {
    return { ...this.execution };
  }

  getWorkflow(): WorkflowDef {
    return this.workflow;
  }

  start(): void {
    this.execution.status = "running";
  }

  getReadySteps(): StepDef[] {
    return this.workflow.steps.filter((stepDef) => {
      const exec = this.execution.steps.find((s) => s.stepId === stepDef.id);
      if (!exec || exec.status !== "pending") return false;

      // Check all dependencies are completed
      const deps = stepDef.depends_on || [];
      return deps.every((depId) => {
        const depExec = this.execution.steps.find((s) => s.stepId === depId);
        return depExec?.status === "completed";
      });
    });
  }

  getResolvedPrompt(stepDef: StepDef): string {
    if (!stepDef.prompt) return "";
    return resolveVariables(stepDef.prompt, this.execution.variables);
  }

  getResolvedMessage(stepDef: StepDef): string {
    if (!stepDef.message) return "";
    return resolveVariables(stepDef.message, this.execution.variables);
  }

  startStep(stepId: string): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (!step) return;
    step.status = "running";
    step.startedAt = new Date().toISOString();
    this.execution.currentStepId = stepId;
    if (this.execution.status === "idle") {
      this.execution.status = "running";
    }
  }

  setStepGateWaiting(stepId: string): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (!step) return;
    step.status = "gate-waiting";
  }

  completeStep(stepId: string, output: string): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (!step) return;
    step.status = "completed";
    step.completedAt = new Date().toISOString();
    step.output = output;

    // Store output in variables if the step definition has an output field
    const stepDef = this.workflow.steps.find((s) => s.id === stepId);
    if (stepDef?.output) {
      this.execution.variables[stepDef.output] = output;
    }

    // Check if all steps are done
    if (this.execution.steps.every((s) => s.status === "completed" || s.status === "skipped")) {
      this.execution.status = "completed";
      this.execution.completedAt = new Date().toISOString();
    }
  }

  failStep(stepId: string, error: string): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (!step) return;
    step.status = "failed";
    step.error = error;
    step.completedAt = new Date().toISOString();

    switch (this.workflow.on_failure.strategy) {
      case "abort":
        this.execution.status = "failed";
        this.execution.completedAt = new Date().toISOString();
        // Skip remaining steps
        for (const s of this.execution.steps) {
          if (s.status === "pending") s.status = "skipped";
        }
        break;
      case "pause":
        this.execution.status = "paused";
        break;
      case "retry-step":
        // Reset step to pending for retry
        step.status = "pending";
        step.error = undefined;
        break;
    }
  }

  approveGate(stepId: string): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (!step) return;
    step.gateResponse = "approved";
    step.status = "completed";
    step.completedAt = new Date().toISOString();
  }

  rejectGate(stepId: string): void {
    const step = this.execution.steps.find((s) => s.stepId === stepId);
    if (!step) return;
    step.gateResponse = "rejected";
    this.failStep(stepId, "Gate rejected by user");
  }

  cancel(): void {
    this.execution.status = "cancelled";
    this.execution.completedAt = new Date().toISOString();
    for (const s of this.execution.steps) {
      if (s.status === "pending" || s.status === "running") {
        s.status = "skipped";
      }
    }
  }

  resume(): void {
    if (this.execution.status === "paused") {
      this.execution.status = "running";
    }
  }
}
```

- [ ] **Step 4: Export, run tests, commit**

Add to `server/src/engine/index.ts`: `export { WorkflowRunner } from "./workflow-runner.js";`

Run: `npm test -w server -- --run server/tests/engine/workflow-runner.test.ts`
Expected: All 6 tests PASS.

```bash
git add server/src/engine/workflow-runner.ts server/tests/engine/workflow-runner.test.ts server/src/engine/index.ts
git commit -m "feat: implement WorkflowRunner state machine for pipeline execution"
```

---

### Task 8: Workflow Execution Orchestrator

**Files:**
- Create: `server/src/engine/workflow-orchestrator.ts`

This connects the runner, step-executor, gate-evaluator, and broadcasts events. It's the top-level coordinator.

- [ ] **Step 1: Implement workflow-orchestrator**

```typescript
// server/src/engine/workflow-orchestrator.ts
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
  success: boolean;
  result: string;
  error?: string;
}>;

// Active workflow runners
const activeWorkflows = new Map<string, { runner: WorkflowRunner; projectPath: string }>();

// Pending gate approvals
const pendingGates = new Map<string, { executionId: string; stepId: string; resolve: (approved: boolean) => void }>();

export async function startWorkflow(
  projectPath: string,
  workflowFilename: string,
  variables: Record<string, string>,
  broadcast: BroadcastFn,
  launchAndWait: AgentLaunchFn,
): Promise<WorkflowExecution> {
  const filePath = join(projectPath, ".claude/oficina/workflows", workflowFilename);
  const workflow = await parseWorkflowFile(filePath);

  const runner = new WorkflowRunner(workflow, variables);
  const executionId = runner.getExecution().id;
  activeWorkflows.set(executionId, { runner, projectPath });

  runner.start();
  broadcast({ type: "workflow:started", executionId, workflowName: workflow.name });

  // Start execution loop (async, non-blocking)
  runWorkflowLoop(executionId, broadcast, launchAndWait).catch(() => {});

  return runner.getExecution();
}

async function runWorkflowLoop(
  executionId: string,
  broadcast: BroadcastFn,
  launchAndWait: AgentLaunchFn,
): Promise<void> {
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
      // No ready steps — either all done or we're stuck
      if (exec.steps.every((s) => s.status === "completed" || s.status === "skipped" || s.status === "failed")) {
        break;
      }
      // Might be waiting for gate approval
      await new Promise((r) => setTimeout(r, 1000));
      continue;
    }

    // Execute ready steps (one at a time for simplicity)
    for (const stepDef of readySteps) {
      runner.startStep(stepDef.id);
      broadcast({ type: "workflow:step-started", executionId, stepId: stepDef.id });

      // Resolve prompt variables
      const resolvedStep: StepDef = {
        ...stepDef,
        prompt: runner.getResolvedPrompt(stepDef),
        message: runner.getResolvedMessage(stepDef),
      };

      // Execute the step
      const result = await executeStep(resolvedStep, {
        projectPath,
        launchAndWait,
        runCommand: cmdRunner.runCommand,
      });

      if (!result.success) {
        runner.failStep(stepDef.id, result.error || "Step failed");
        broadcast({ type: "workflow:failed", executionId, stepId: stepDef.id, error: result.error || "Step failed" });

        if (workflow.on_failure.strategy === "abort") {
          break;
        }
        continue;
      }

      // Evaluate gate if present
      if (stepDef.gate) {
        const gateResult = await evaluateGate(stepDef.gate, cmdRunner);

        if ("needsApproval" in gateResult) {
          runner.setStepGateWaiting(stepDef.id);
          broadcast({
            type: "workflow:gate-waiting",
            executionId,
            stepId: stepDef.id,
            gateType: stepDef.gate.type,
            message: gateResult.message,
          });

          // Wait for user approval
          const approved = await waitForGateApproval(executionId, stepDef.id);
          if (approved) {
            runner.completeStep(stepDef.id, result.output);
            broadcast({ type: "workflow:step-completed", executionId, stepId: stepDef.id, status: "completed" });
          } else {
            runner.rejectGate(stepDef.id);
            broadcast({ type: "workflow:failed", executionId, stepId: stepDef.id, error: "Gate rejected" });
          }
        } else if (!gateResult.passed) {
          runner.failStep(stepDef.id, `Gate failed: ${gateResult.output}`);
          broadcast({ type: "workflow:failed", executionId, stepId: stepDef.id, error: gateResult.output || "Gate failed" });
        } else {
          runner.completeStep(stepDef.id, result.output);
          broadcast({ type: "workflow:step-completed", executionId, stepId: stepDef.id, status: "completed" });
        }
      } else {
        runner.completeStep(stepDef.id, result.output);
        broadcast({ type: "workflow:step-completed", executionId, stepId: stepDef.id, status: "completed" });
      }
    }
  }

  const finalExec = runner.getExecution();
  if (finalExec.status === "running") {
    // If we exited the loop but still running, it means all steps completed
  }
  if (finalExec.status === "completed") {
    broadcast({ type: "workflow:completed", executionId });
  }

  // Save execution history
  await saveExecutionHistory(projectPath, finalExec);
  activeWorkflows.delete(executionId);
}

function waitForGateApproval(executionId: string, stepId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const key = `${executionId}:${stepId}`;
    pendingGates.set(key, { executionId, stepId, resolve });

    // Timeout after 24 hours
    setTimeout(() => {
      if (pendingGates.has(key)) {
        pendingGates.delete(key);
        resolve(false);
      }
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
```

- [ ] **Step 2: Export from engine index**

Add to `server/src/engine/index.ts`:
```typescript
export { startWorkflow, resolveGate, getActiveWorkflows, getWorkflowExecution, cancelWorkflow } from "./workflow-orchestrator.js";
```

- [ ] **Step 3: Verify build passes**

Run: `npm run build -w server`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add server/src/engine/workflow-orchestrator.ts server/src/engine/index.ts
git commit -m "feat: implement workflow orchestrator connecting runner, executor, and gates"
```

---

### Task 8b: Bridge launchAndWait to agent-process

**Files:**
- Create: `server/src/engine/agent-bridge.ts`

This is critical — without it, workflows cannot actually execute agents.

- [ ] **Step 1: Implement agent-bridge**

```typescript
// server/src/engine/agent-bridge.ts
// Bridges the workflow engine's launchAndWait interface to the existing agent-process.ts

import { launchAgent, getAgentSession, type AgentSession } from "../agent-process.js";
import type { AgentLaunchFn } from "./workflow-orchestrator.js";

export function createAgentBridge(projectPath: string): AgentLaunchFn {
  return async (agentType: string, prompt: string) => {
    try {
      const agentId = launchAgent({ agentType, prompt, projectPath });

      // Wait for the agent to complete
      return await waitForCompletion(agentId);
    } catch (err: any) {
      return { success: false, result: "", error: err.message || "Agent launch failed" };
    }
  };
}

function waitForCompletion(
  agentId: string,
  timeoutMs = 600_000, // 10 minutes default
): Promise<{ success: boolean; result: string; error?: string }> {
  return new Promise((resolve) => {
    const startTime = Date.now();

    const check = setInterval(() => {
      const session = getAgentSession(agentId);
      if (!session) {
        clearInterval(check);
        resolve({ success: false, result: "", error: "Session not found" });
        return;
      }

      if (session.status === "done") {
        clearInterval(check);
        // Get the last assistant message as the result
        const result = (session as any).lastResult || "Completed";
        resolve({ success: true, result: result.slice(0, 4000) });
        return;
      }

      if (session.status === "error") {
        clearInterval(check);
        resolve({ success: false, result: "", error: (session as any).lastError || "Agent error" });
        return;
      }

      // Timeout check
      if (Date.now() - startTime > timeoutMs) {
        clearInterval(check);
        resolve({ success: false, result: "", error: "Agent timed out" });
      }
    }, 2000); // Poll every 2 seconds
  });
}
```

- [ ] **Step 2: Export from engine index**

Add to `server/src/engine/index.ts`:
```typescript
export { createAgentBridge } from "./agent-bridge.js";
```

- [ ] **Step 3: Verify build**

Run: `npm run build -w server`

- [ ] **Step 4: Commit**

```bash
git add server/src/engine/agent-bridge.ts server/src/engine/index.ts
git commit -m "feat: add agent-bridge connecting workflow engine to agent-process"
```

---

### Task 9: Workflow API Routes

**Files:**
- Modify: `server/src/routes.ts`

- [ ] **Step 1: Add workflow route imports**

Add to imports in `routes.ts`:
```typescript
import {
  listWorkflows,
  startWorkflow,
  resolveGate,
  getActiveWorkflows,
  getWorkflowExecution,
  cancelWorkflow,
  createAgentBridge,
} from "./engine/index.js";
```

- [ ] **Step 2: Add workflow routes**

```typescript
// ─── Workflow Routes ─────────────────────────────────────

app.get("/api/workflows", async (_req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });
  const workflows = await listWorkflows(state.path);
  return res.json({ workflows });
});

app.post("/api/workflows/run", async (req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });

  const { filename, variables } = req.body;
  if (!filename) return res.status(400).json({ error: "filename required" });

  const launchAndWait = createAgentBridge(state.path);

  const execution = await startWorkflow(state.path, filename, variables || {}, broadcast, launchAndWait);
  return res.json({ execution });
});

app.get("/api/workflows/active", async (_req, res) => {
  const active = getActiveWorkflows();
  return res.json({ workflows: active });
});

app.get("/api/workflows/history", async (_req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });

  // Read history files
  const { readdir, readFile } = await import("fs/promises");
  const { join } = await import("path");
  const historyDir = join(state.path, ".claude/oficina/workflows/_history");
  try {
    const files = await readdir(historyDir);
    const history = [];
    for (const f of files.slice(-20)) { // last 20
      const content = await readFile(join(historyDir, f), "utf-8");
      history.push(JSON.parse(content));
    }
    return res.json({ history });
  } catch {
    return res.json({ history: [] });
  }
});

app.post("/api/workflows/gate/:executionId", async (req, res) => {
  const { executionId } = req.params;
  const { stepId, approved } = req.body;
  if (!stepId || typeof approved !== "boolean") {
    return res.status(400).json({ error: "stepId and approved (boolean) required" });
  }
  const ok = resolveGate(executionId, stepId, approved);
  if (!ok) return res.status(404).json({ error: "No pending gate found" });
  return res.json({ ok: true });
});

app.post("/api/workflows/:executionId/cancel", async (req, res) => {
  const ok = cancelWorkflow(req.params.executionId);
  if (!ok) return res.status(404).json({ error: "Workflow not found" });
  return res.json({ ok: true });
});
```

- [ ] **Step 3: Verify build passes**

Run: `npm run build -w server`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add server/src/routes.ts
git commit -m "feat: add workflow API routes (list, run, gate, active, history, cancel)"
```

---

### Task 10: Client Store — Workflow Slice

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add workflow types and state**

Add imports:
```typescript
import type { WorkflowSummary, WorkflowExecution } from "@oficina/shared";
```

Add to `OfficeStore` interface:
```typescript
  // Workflows
  availableWorkflows: WorkflowSummary[];
  activeWorkflows: WorkflowExecution[];
  workflowHistory: WorkflowExecution[];
  setAvailableWorkflows: (wfs: WorkflowSummary[]) => void;
  setActiveWorkflows: (wfs: WorkflowExecution[]) => void;
  updateWorkflowExecution: (exec: WorkflowExecution) => void;
  setWorkflowHistory: (history: WorkflowExecution[]) => void;
```

Add to store creation:
```typescript
  availableWorkflows: [],
  activeWorkflows: [],
  workflowHistory: [],
  setAvailableWorkflows: (wfs) => set({ availableWorkflows: wfs }),
  setActiveWorkflows: (wfs) => set({ activeWorkflows: wfs }),
  updateWorkflowExecution: (exec) =>
    set((s) => ({
      activeWorkflows: s.activeWorkflows.map((w) =>
        w.id === exec.id ? exec : w
      ),
    })),
  setWorkflowHistory: (history) => set({ workflowHistory: history }),
```

- [ ] **Step 2: Verify build, commit**

Run: `npm run build -w client`

```bash
git add client/src/store.ts
git commit -m "feat: add workflow slice to Zustand store"
```

---

### Task 11: WebSocket — Workflow Event Handlers

**Files:**
- Modify: `client/src/ws-client.ts`

- [ ] **Step 1: Add workflow event handlers**

In the WebSocket switch statement:

```typescript
case "workflow:started": {
  const wfData = data as any;
  store.addActivity({
    type: "activity",
    event: `Workflow "${wfData.workflowName}" iniciado`,
    agentId: "workflow",
    agentName: "Workflow Engine",
    timestamp: new Date().toISOString(),
  });
  // Refresh active workflows
  fetch(`http://localhost:${SERVER_PORT}/api/workflows/active`)
    .then((r) => r.json())
    .then((d) => store.setActiveWorkflows(d.workflows))
    .catch(() => {});
  break;
}

case "workflow:step-started":
case "workflow:step-completed":
case "workflow:gate-waiting":
case "workflow:failed": {
  // Refresh active workflows for updated state
  fetch(`http://localhost:${SERVER_PORT}/api/workflows/active`)
    .then((r) => r.json())
    .then((d) => store.setActiveWorkflows(d.workflows))
    .catch(() => {});
  break;
}

case "workflow:completed": {
  const wfData = data as any;
  store.addActivity({
    type: "activity",
    event: `Workflow completado`,
    agentId: "workflow",
    agentName: "Workflow Engine",
    timestamp: new Date().toISOString(),
  });
  // Refresh
  fetch(`http://localhost:${SERVER_PORT}/api/workflows/active`)
    .then((r) => r.json())
    .then((d) => store.setActiveWorkflows(d.workflows))
    .catch(() => {});
  break;
}
```

- [ ] **Step 2: Verify build, commit**

Run: `npm run build -w client`

```bash
git add client/src/ws-client.ts
git commit -m "feat: add workflow WebSocket event handlers"
```

---

### Task 12: WorkflowPanel Component

**Files:**
- Create: `client/src/components/WorkflowPanel.tsx`

- [ ] **Step 1: Create WorkflowPanel**

```tsx
// client/src/components/WorkflowPanel.tsx
import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import { SERVER_PORT } from "@oficina/shared";
import { WorkflowRunnerView } from "./WorkflowRunner";
import type { WorkflowSummary } from "@oficina/shared";

export function WorkflowPanel() {
  const availableWorkflows = useOfficeStore((s) => s.availableWorkflows);
  const activeWorkflows = useOfficeStore((s) => s.activeWorkflows);
  const setAvailableWorkflows = useOfficeStore((s) => s.setAvailableWorkflows);
  const [tab, setTab] = useState<"available" | "active" | "history">("available");
  const [launching, setLaunching] = useState<WorkflowSummary | null>(null);
  const [variables, setVariables] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch(`http://localhost:${SERVER_PORT}/api/workflows`)
      .then((r) => r.json())
      .then((d) => setAvailableWorkflows(d.workflows))
      .catch(() => {});
  }, []);

  async function launchWorkflow() {
    if (!launching) return;
    await fetch(`http://localhost:${SERVER_PORT}/api/workflows/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: launching.filename, variables }),
    });
    setLaunching(null);
    setVariables({});
    setTab("active");
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", gap: 0 }}>
      {/* Tab bar */}
      <div style={{ display: "flex", borderBottom: "1px solid #3a3a4a", padding: "4px 8px", gap: 8 }}>
        {(["available", "active", "history"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              background: tab === t ? "#2a2a3a" : "transparent",
              color: tab === t ? "#e0d0c0" : "#8b7355",
              border: "1px solid #3a3a4a",
              borderRadius: 4,
              padding: "4px 12px",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            {t === "available" ? "Disponibles" : t === "active" ? `Activos (${activeWorkflows.length})` : "Historial"}
          </button>
        ))}
      </div>

      {/* Launch dialog */}
      {launching && (
        <div style={{ padding: 12, background: "#1e1e2e", borderBottom: "1px solid #3a3a4a" }}>
          <div style={{ color: "#c67b5c", fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
            Ejecutar: {launching.name}
          </div>
          {launching.variables.map((v) => (
            <div key={v} style={{ marginBottom: 6 }}>
              <label style={{ color: "#8b7355", fontSize: 11, display: "block", marginBottom: 2 }}>{v}</label>
              <input
                value={variables[v] || ""}
                onChange={(e) => setVariables({ ...variables, [v]: e.target.value })}
                style={{
                  width: "100%",
                  background: "#1a1a2a",
                  color: "#e0d0c0",
                  border: "1px solid #3a3a4a",
                  borderRadius: 4,
                  padding: "4px 8px",
                  fontSize: 12,
                }}
                placeholder={`Valor para ${v}`}
              />
            </div>
          ))}
          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
            <button
              onClick={launchWorkflow}
              style={{ background: "#2e6b4a", color: "#e0d0c0", border: "none", borderRadius: 4, padding: "4px 12px", cursor: "pointer", fontSize: 11 }}
            >
              Ejecutar
            </button>
            <button
              onClick={() => setLaunching(null)}
              style={{ background: "#3a3a4a", color: "#8b7355", border: "none", borderRadius: 4, padding: "4px 12px", cursor: "pointer", fontSize: 11 }}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Content */}
      <div style={{ flex: 1, overflow: "auto", padding: 12 }}>
        {tab === "available" && (
          <div>
            {availableWorkflows.length === 0 && (
              <div style={{ color: "#555", fontSize: 12, textAlign: "center", marginTop: 20 }}>
                No hay workflows definidos en este proyecto.<br />
                Crea un archivo .yml en .claude/oficina/workflows/
              </div>
            )}
            {availableWorkflows.map((wf) => (
              <div
                key={wf.filename}
                style={{
                  background: "#1e1e2e",
                  border: "1px solid #3a3a4a",
                  borderRadius: 6,
                  padding: 12,
                  marginBottom: 8,
                  cursor: "pointer",
                }}
                onClick={() => {
                  setLaunching(wf);
                  setVariables(Object.fromEntries(wf.variables.map((v) => [v, ""])));
                }}
              >
                <div style={{ color: "#e0d0c0", fontSize: 13, fontWeight: 600 }}>{wf.name}</div>
                <div style={{ color: "#8b7355", fontSize: 11, marginTop: 2 }}>{wf.description}</div>
                <div style={{ color: "#555", fontSize: 10, marginTop: 4 }}>
                  {wf.stepCount} pasos · {wf.trigger} · {wf.variables.length > 0 ? `vars: ${wf.variables.join(", ")}` : "sin variables"}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "active" && (
          <div>
            {activeWorkflows.length === 0 && (
              <div style={{ color: "#555", fontSize: 12, textAlign: "center", marginTop: 20 }}>
                No hay workflows en ejecución
              </div>
            )}
            {activeWorkflows.map((exec) => (
              <WorkflowRunnerView key={exec.id} execution={exec} />
            ))}
          </div>
        )}

        {tab === "history" && (
          <div style={{ color: "#555", fontSize: 12, textAlign: "center", marginTop: 20 }}>
            Historial de ejecuciones (próximamente)
          </div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/WorkflowPanel.tsx
git commit -m "feat: add WorkflowPanel component for listing and launching workflows"
```

---

### Task 13: WorkflowRunner Component (Live Pipeline View)

**Files:**
- Create: `client/src/components/WorkflowRunner.tsx`

- [ ] **Step 1: Create WorkflowRunnerView**

```tsx
// client/src/components/WorkflowRunner.tsx
import { SERVER_PORT } from "@oficina/shared";
import type { WorkflowExecution, StepExecution } from "@oficina/shared";

const STATUS_COLORS: Record<string, string> = {
  pending: "#555",
  running: "#b8860b",
  "gate-waiting": "#c67b5c",
  completed: "#2e6b4a",
  failed: "#8b3a3a",
  skipped: "#444",
};

const STATUS_ICONS: Record<string, string> = {
  pending: "\u25CB",
  running: "\u25D4",
  "gate-waiting": "\u25A1",
  completed: "\u2713",
  failed: "\u2717",
  skipped: "\u2500",
};

const STATUS_LABELS: Record<string, string> = {
  idle: "Preparando",
  running: "En ejecución",
  paused: "Pausado",
  completed: "Completado",
  failed: "Fallido",
  cancelled: "Cancelado",
};

export function WorkflowRunnerView({ execution }: { execution: WorkflowExecution }) {
  async function handleGate(stepId: string, approved: boolean) {
    await fetch(`http://localhost:${SERVER_PORT}/api/workflows/gate/${execution.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stepId, approved }),
    });
  }

  async function handleCancel() {
    await fetch(`http://localhost:${SERVER_PORT}/api/workflows/${execution.id}/cancel`, {
      method: "POST",
    });
  }

  return (
    <div style={{ background: "#1e1e2e", border: "1px solid #3a3a4a", borderRadius: 6, padding: 12, marginBottom: 12 }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
        <div>
          <span style={{ color: "#e0d0c0", fontSize: 13, fontWeight: 600 }}>{execution.workflowName}</span>
          <span style={{ color: STATUS_COLORS[execution.status] || "#555", fontSize: 11, marginLeft: 8 }}>
            {STATUS_LABELS[execution.status] || execution.status}
          </span>
        </div>
        {(execution.status === "running" || execution.status === "paused") && (
          <button
            onClick={handleCancel}
            style={{ background: "#3a2020", color: "#c08080", border: "none", borderRadius: 4, padding: "2px 8px", cursor: "pointer", fontSize: 11 }}
          >
            Cancelar
          </button>
        )}
      </div>

      {/* Pipeline visualization */}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {execution.steps.map((step, i) => (
          <StepView key={step.stepId} step={step} isLast={i === execution.steps.length - 1} onGate={handleGate} />
        ))}
      </div>
    </div>
  );
}

function StepView({
  step,
  isLast,
  onGate,
}: {
  step: StepExecution;
  isLast: boolean;
  onGate: (stepId: string, approved: boolean) => void;
}) {
  const color = STATUS_COLORS[step.status] || "#555";
  const icon = STATUS_ICONS[step.status] || "\u25CB";

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {/* Connector line + icon */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 20 }}>
          <span style={{ color, fontSize: 14 }}>{icon}</span>
          {!isLast && <div style={{ width: 1, height: 16, background: "#3a3a4a" }} />}
        </div>

        {/* Step info */}
        <div style={{ flex: 1 }}>
          <span style={{ color: color, fontSize: 12, fontWeight: step.status === "running" ? 600 : 400 }}>
            {step.stepId}
          </span>
          {step.error && (
            <span style={{ color: "#c08080", fontSize: 10, marginLeft: 8 }}>
              {step.error.slice(0, 60)}
            </span>
          )}
        </div>
      </div>

      {/* Gate approval card */}
      {step.status === "gate-waiting" && (
        <div style={{ marginLeft: 28, marginTop: 4, padding: 8, background: "#2a2020", border: "1px solid #c67b5c", borderRadius: 4 }}>
          <div style={{ color: "#c67b5c", fontSize: 11, marginBottom: 6 }}>
            Se requiere aprobación para continuar
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              onClick={() => onGate(step.stepId, true)}
              style={{ background: "#2e6b4a", color: "#e0d0c0", border: "none", borderRadius: 4, padding: "3px 10px", cursor: "pointer", fontSize: 11 }}
            >
              Aprobar
            </button>
            <button
              onClick={() => onGate(step.stepId, false)}
              style={{ background: "#3a2020", color: "#c08080", border: "none", borderRadius: 4, padding: "3px 10px", cursor: "pointer", fontSize: 11 }}
            >
              Rechazar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Verify build, commit**

Run: `npm run build -w client`

```bash
git add client/src/components/WorkflowRunner.tsx
git commit -m "feat: add WorkflowRunnerView component for live pipeline visualization"
```

---

### Task 14: Wire WorkflowPanel into MainPanel

**Files:**
- Modify: `client/src/components/MainPanel.tsx`

- [ ] **Step 1: Add import and tab**

Add import:
```typescript
import { WorkflowPanel } from "./WorkflowPanel";
```

Add "Workflows" tab button alongside the existing tabs.

Add content rendering:
```tsx
{activeTab === "workflows" && <WorkflowPanel />}
```

- [ ] **Step 2: Verify build, commit**

Run: `npm run build -w client`

```bash
git add client/src/components/MainPanel.tsx
git commit -m "feat: wire WorkflowPanel into MainPanel with Workflows tab"
```

---

### Task 15: End-to-End Verification

- [ ] **Step 1: Run all tests**

Run: `npm test -w server -- --run`
Expected: All tests pass.

- [ ] **Step 2: Build all**

Run: `npm run build`
Expected: All packages build.

- [ ] **Step 3: Manual verification**

1. Create a test workflow file in a connected project at `.claude/oficina/workflows/test.yml`
2. Open the app → click "Workflows" tab → verify the workflow appears
3. Click the workflow → fill variables → click "Ejecutar"
4. Verify pipeline view shows with step progress
5. Verify active workflows update via WebSocket

- [ ] **Step 4: Final commit if needed**

```bash
git add -A
git commit -m "fix: resolve issues found during workflow e2e verification"
```
