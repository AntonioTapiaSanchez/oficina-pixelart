import { readFile, readdir } from "fs/promises";
import { join } from "path";
import yaml from "js-yaml";
import type { WorkflowDef, WorkflowSummary } from "@oficina/shared";

const WORKFLOWS_DIR = ".claude/oficina/workflows";

export async function parseWorkflowFile(filePath: string): Promise<WorkflowDef> {
  const content = await readFile(filePath, "utf-8");
  return yaml.load(content) as WorkflowDef;
}

export function parseWorkflowYaml(content: string): WorkflowDef {
  return yaml.load(content) as WorkflowDef;
}

export function validateWorkflow(wf: WorkflowDef): string[] {
  const errors: string[] = [];
  const stepIds = new Set(wf.steps.map((s) => s.id));

  for (const step of wf.steps) {
    for (const dep of step.depends_on || []) {
      if (!stepIds.has(dep)) {
        errors.push(`Step "${step.id}" depends on "${dep}" which does not exist`);
      }
    }
  }

  // Circular dependency check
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

  for (const step of wf.steps) {
    // Data nodes, gate-only nodes, and http-request nodes don't need agent or action
    const isDataNode = step._meta?.nodeType === "data";
    const isGateOnly = step.gate && !step.agent && !step.action && !step.httpRequest;
    const isHttpRequest = !!step.httpRequest;
    if (!step.agent && !step.action && !isDataNode && !isGateOnly && !isHttpRequest) {
      errors.push(`Step "${step.id}" must have either "agent", "action", "httpRequest", or "gate"`);
    }
  }

  return errors;
}

export async function listWorkflows(projectPath: string, includeContent = false): Promise<WorkflowSummary[]> {
  const dir = join(projectPath, WORKFLOWS_DIR);
  const summaries: WorkflowSummary[] = [];

  async function scanDir(currentDir: string, prefix: string) {
    try {
      const entries = await readdir(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith("_")) continue;
        const fullPath = join(currentDir, entry.name);
        if (entry.isDirectory()) {
          await scanDir(fullPath, prefix ? `${prefix}/${entry.name}` : entry.name);
          continue;
        }
        if (!entry.name.endsWith(".yml") && !entry.name.endsWith(".yaml")) continue;
        try {
          const raw = await readFile(fullPath, "utf-8");
          const wf = parseWorkflowYaml(raw);
          const relFilename = prefix ? `${prefix}/${entry.name}` : entry.name;
          const summary: WorkflowSummary & { content?: string } = {
            name: wf.name, description: wf.description, trigger: wf.trigger,
            stepCount: wf.steps.length, variables: Object.keys(wf.variables || {}), filename: relFilename,
          };
          if (includeContent) summary.content = raw;
          summaries.push(summary);
        } catch { /* skip invalid */ }
      }
    } catch { /* dir may not exist */ }
  }

  await scanDir(dir, "");
  return summaries;
}
