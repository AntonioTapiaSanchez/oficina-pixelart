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
      name: "Bad", description: "", trigger: "manual" as const,
      steps: [{ id: "a", agent: "x", depends_on: ["nonexistent"] }],
      variables: {}, on_failure: { strategy: "pause" as const, notify: true },
    };
    const errors = validateWorkflow(wf);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toContain("nonexistent");
  });

  it("validates no circular dependencies", () => {
    const wf = {
      name: "Circular", description: "", trigger: "manual" as const,
      steps: [
        { id: "a", agent: "x", depends_on: ["b"] },
        { id: "b", agent: "y", depends_on: ["a"] },
      ],
      variables: {}, on_failure: { strategy: "pause" as const, notify: true },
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
