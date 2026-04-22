import * as dagre from "dagre";
import * as yaml from "js-yaml";
import type { Node, Edge } from "@xyflow/react";
import type { WorkflowDef, StepDef } from "@oficina/shared";

// ─── Node type resolution ────────────────────────────────────────────────────

export function resolveNodeType(step: StepDef): string {
  // Explicit nodeType in metadata always wins
  if (step._meta?.nodeType) return step._meta.nodeType;
  // Gate detection: if it has a gate block, it's a gate (even if it also has agent)
  if (step.gate) return "gate";
  if (step.httpRequest) return "http-request";
  if (step.action) return "action";
  return "agent";
}

// ─── Node data builder ───────────────────────────────────────────────────────

export function buildNodeData(
  step: StepDef,
  nodeType: string,
  workflowVariables?: Record<string, string>
): Record<string, unknown> {
  const label = step.id;

  switch (nodeType) {
    case "agent":
      return {
        label,
        agent: step.agent ?? "",
        prompt: step.prompt ?? "",
        inputs: step.inputs ?? [],
        outputs: step.outputs ?? [],
      };

    case "action":
      return {
        label,
        action: step.action ?? "",
        command: step.command ?? "",
        inputs: step.inputs ?? [],
        outputs: step.outputs ?? [],
      };

    case "gate":
      return {
        label,
        gateType: step.gate?.type ?? "approval",
        message: step.gate?.message ?? step.message ?? "",
      };

    case "data": {
      // Build fields from workflow variables
      const fields: Array<{ key: string; value: string }> = [];
      if (workflowVariables) {
        for (const [key, value] of Object.entries(workflowVariables)) {
          fields.push({ key, value: String(value ?? "") });
        }
      }
      return {
        label,
        fields,
      };
    }

    case "http-request":
      return {
        label,
        method: step.httpRequest?.method || "GET",
        url: step.httpRequest?.url || "",
        headers: step.httpRequest?.headers
          ? Object.entries(step.httpRequest.headers).map(([k, v]) => `${k}: ${v}`).join("\n")
          : "",
        body: step.httpRequest?.body || "",
        inputs: step.inputs ?? [],
        outputs: step.outputs ?? [],
      };

    default:
      return { label };
  }
}

// ─── Dagre auto-layout ───────────────────────────────────────────────────────

export function applyDagreLayout(nodes: Node[], edges: Edge[]): void {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", nodesep: 60, ranksep: 120 });

  const nodeWidth = 260;
  const nodeHeight = 180;

  for (const node of nodes) {
    g.setNode(node.id, { width: nodeWidth, height: nodeHeight });
  }

  for (const edge of edges) {
    g.setEdge(edge.source, edge.target);
  }

  dagre.layout(g);

  for (const node of nodes) {
    const pos = g.node(node.id);
    if (pos) {
      node.position = {
        x: pos.x - nodeWidth / 2,
        y: pos.y - nodeHeight / 2,
      };
    }
  }
}

// ─── Parse YAML → React Flow ─────────────────────────────────────────────────

export interface FlowParseResult {
  nodes: Node[];
  edges: Edge[];
  workflowMeta: {
    name: string;
    description: string;
    trigger: string;
    variables: Record<string, string>;
  };
}

export function parseToFlow(yamlContent: string): FlowParseResult {
  const workflow = yaml.load(yamlContent) as WorkflowDef;

  const steps: StepDef[] = workflow.steps ?? [];
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  let hasPositions = false;

  const workflowVars = workflow.variables ?? {};

  for (const step of steps) {
    const nodeType = resolveNodeType(step);
    // Pass workflow variables to data nodes so they populate their fields
    const data = buildNodeData(step, nodeType, nodeType === "data" ? workflowVars : undefined);

    const node: Node = {
      id: step.id,
      type: nodeType,
      position: step._meta?.position ?? { x: 0, y: 0 },
      data,
    };

    if (step._meta?.position) {
      hasPositions = true;
    }

    nodes.push(node);

    // Build edges from depends_on — use default dependency handles
    for (const dep of step.depends_on ?? []) {
      edges.push({
        id: `${dep}->${step.id}`,
        source: dep,
        sourceHandle: "dep-out",
        target: step.id,
        targetHandle: "dep-in",
        type: "animated",
      });
    }
  }

  if (!hasPositions) {
    applyDagreLayout(nodes, edges);
  }

  const workflowMeta = {
    name: workflow.name ?? "",
    description: workflow.description ?? "",
    trigger: workflow.trigger ?? "manual",
    variables: workflow.variables ?? {},
  };

  return { nodes, edges, workflowMeta };
}

// ─── Serialize React Flow → YAML ─────────────────────────────────────────────

export function serializeToYaml(
  nodes: Node[],
  edges: Edge[],
  meta: {
    name: string;
    description: string;
    trigger: string;
    variables?: Record<string, string>;
    onFailure?: { strategy: string; notify: boolean };
  }
): string {
  // Build reverse dependency map: targetId → [sourceId, ...]
  const dependsMap = new Map<string, string[]>();
  for (const edge of edges) {
    const deps = dependsMap.get(edge.target) ?? [];
    deps.push(edge.source);
    dependsMap.set(edge.target, deps);
  }

  // Collect variables from data nodes' fields
  const variables: Record<string, string> = { ...(meta.variables ?? {}) };
  for (const node of nodes) {
    if (node.type === "data") {
      const fields = (node.data.fields as Array<{ key: string; value?: string }>) ?? [];
      for (const field of fields) {
        if (field.key) {
          variables[field.key] = field.value ?? "";
        }
      }
    }
  }

  const steps = nodes
    .map((node) => {
      const d = node.data as Record<string, unknown>;
      const nodeType = node.type ?? "agent";
      const deps = dependsMap.get(node.id);

      const step: Record<string, unknown> = {
        id: node.id,
      };

      if (deps && deps.length > 0) {
        step.depends_on = deps;
      }

      switch (nodeType) {
        case "agent":
          if (d.agent) step.agent = d.agent;
          if (d.prompt) step.prompt = d.prompt;
          if (Array.isArray(d.inputs) && (d.inputs as unknown[]).length > 0) step.inputs = d.inputs;
          if (Array.isArray(d.outputs) && (d.outputs as unknown[]).length > 0) step.outputs = d.outputs;
          break;

        case "action":
          if (d.action) step.action = d.action;
          if (d.command) step.command = d.command;
          if (Array.isArray(d.inputs) && (d.inputs as unknown[]).length > 0) step.inputs = d.inputs;
          if (Array.isArray(d.outputs) && (d.outputs as unknown[]).length > 0) step.outputs = d.outputs;
          break;

        case "gate":
          step.gate = {
            type: d.gateType ?? "approval",
            ...(d.message ? { message: d.message } : {}),
          };
          break;

        case "http-request": {
          const headersObj: Record<string, string> = {};
          if (d.headers) {
            (d.headers as string).split("\n").filter(Boolean).forEach((line: string) => {
              const [key, ...rest] = line.split(":");
              if (key && rest.length) headersObj[key.trim()] = rest.join(":").trim();
            });
          }
          step.httpRequest = {
            method: (d.method as string) || "GET",
            url: (d.url as string) || "",
            ...(Object.keys(headersObj).length > 0 ? { headers: headersObj } : {}),
            ...(d.body ? { body: d.body as string } : {}),
          };
          if (Array.isArray(d.inputs) && (d.inputs as unknown[]).length > 0) step.inputs = d.inputs;
          if (Array.isArray(d.outputs) && (d.outputs as unknown[]).length > 0) step.outputs = d.outputs;
          break;
        }

        case "data": {
          // Data nodes produce outputs from their fields
          const fields = (d.fields as Array<{ key: string; value?: string }>) ?? [];
          const outputs = fields
            .filter((f) => f.key)
            .map((f) => ({ name: f.key, description: `Variable: ${f.key}` }));
          if (outputs.length > 0) step.outputs = outputs;
          break;
        }
      }

      step._meta = {
        position: node.position,
        nodeType,
      };

      return step;
    });

  const workflow: Record<string, unknown> = {
    name: meta.name,
    description: meta.description,
    trigger: meta.trigger,
    variables,
    on_failure: meta.onFailure ?? { strategy: "pause", notify: true },
    steps,
    _meta: { editorVersion: 1 },
  };

  return yaml.dump(workflow, {
    lineWidth: -1,
    noRefs: true,
    quotingType: '"',
  } as yaml.DumpOptions);
}

// ─── Cycle detection ─────────────────────────────────────────────────────────

export function wouldCreateCycle(
  edges: Edge[],
  source: string,
  target: string
): boolean {
  // Build adjacency map from existing edges plus proposed edge
  const adj = new Map<string, Set<string>>();

  for (const edge of edges) {
    const neighbors = adj.get(edge.source) ?? new Set<string>();
    neighbors.add(edge.target);
    adj.set(edge.source, neighbors);
  }

  // Add the proposed edge
  const proposed = adj.get(source) ?? new Set<string>();
  proposed.add(target);
  adj.set(source, proposed);

  // DFS from target to check if source is reachable (would form a cycle)
  const visited = new Set<string>();
  const stack = [target];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === source) return true;
    if (visited.has(current)) continue;
    visited.add(current);

    const neighbors = adj.get(current);
    if (neighbors) {
      for (const neighbor of neighbors) {
        stack.push(neighbor);
      }
    }
  }

  return false;
}
