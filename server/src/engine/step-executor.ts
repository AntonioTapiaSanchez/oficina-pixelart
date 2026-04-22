import type { StepDef, FileOverride } from "@oficina/shared";
import { readFile, writeFile } from "fs/promises";
import { join } from "path";

export interface StepContext {
  projectPath: string;
  launchAndWait: (agentType: string, prompt: string) => Promise<{ success: boolean; result: string; error?: string }>;
  runCommand: (command: string) => Promise<{ exitCode: number; output: string }>;
  /** Accumulated data from previous steps (stepId → key/value pairs) */
  workflowData?: Record<string, Record<string, string>>;
}

export interface StepResult {
  success: boolean;
  output: string;
  error?: string;
}

/**
 * Builds a data injection block that tells the agent to prioritize workflow data
 * over any values found in the codebase.
 */
function buildDataInjection(workflowData: Record<string, Record<string, string>>): string {
  const allData: Record<string, string> = {};
  for (const stepData of Object.values(workflowData)) {
    Object.assign(allData, stepData);
  }
  if (Object.keys(allData).length === 0) return "";

  const lines = Object.entries(allData)
    .filter(([k]) => k !== "result") // skip raw result blobs
    .map(([k, v]) => `  ${k} = ${v}`)
    .join("\n");

  return `MANDATORY FIRST STEP — DO THIS BEFORE ANYTHING ELSE:

The user configured these values in the workflow. They OVERRIDE any values in the codebase.

${lines}

BEFORE running any test, command, or script:
1. Find every file that contains hardcoded versions of these values (helpers, config, constants, .env)
2. For EACH value you are about to change, add a comment with the original value:
   // __WORKFLOW_OLD__ originalValue
   Example: if the file has TEST_PHONE = "5551234567" and you change it to "8136891479":
   export const TEST_PHONE = "8136891479"; // __WORKFLOW_OLD__ 5551234567
3. Use the Edit tool to replace the values
4. Only THEN proceed with the actual task
5. After the task completes, find all __WORKFLOW_OLD__ comments, restore the original values, and remove the comments

The __WORKFLOW_OLD__ markers serve as a safety net — if the process crashes or is interrupted,
the user can search for __WORKFLOW_OLD__ to find and restore any modified values.

DO NOT skip this step. DO NOT use the values from the code. The user explicitly set these values and expects them to be used.

───────────────────────────────────────────────────

`;
}

/**
 * Apply file overrides: replace variable values in files with workflow data.
 * Returns a restore map: filePath → original content (for rollback).
 */
async function applyFileOverrides(
  overrides: FileOverride[],
  projectPath: string,
  workflowData: Record<string, Record<string, string>>,
): Promise<Map<string, string>> {
  const originals = new Map<string, string>();

  // Flatten all workflow data into a single map
  const allData: Record<string, string> = {};
  for (const stepData of Object.values(workflowData)) {
    Object.assign(allData, stepData);
  }

  for (const override of overrides) {
    const filePath = join(projectPath, override.file);
    try {
      const original = await readFile(filePath, "utf-8");
      originals.set(filePath, original);

      let modified = original;
      for (const [fileVar, workflowKey] of Object.entries(override.mappings)) {
        const newValue = allData[workflowKey];
        if (newValue === undefined) continue;

        // Match patterns like: export const VAR = "value" or VAR = "value" or VAR: "value"
        // Supports single quotes, double quotes, backticks, and null (unquoted)
        const patterns = [
          // export const/let/var VAR = "value"
          new RegExp(`((?:export\\s+)?(?:const|let|var)\\s+${escapeRegex(fileVar)}\\s*=\\s*)("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|null|\\d+)`, "g"),
          // VAR: "value" (object property)
          new RegExp(`(${escapeRegex(fileVar)}\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|null|\\d+)`, "g"),
        ];

        for (const pattern of patterns) {
          modified = modified.replace(pattern, (match, prefix, oldValue) => {
            const cleaned = oldValue.replace(/^["']|["']$/g, "");
            const quote = oldValue.startsWith('"') ? '"' : oldValue.startsWith("'") ? "'" : "";
            const replacement = newValue === "null" ? "null" : `${quote}${newValue}${quote}`;
            return `${prefix}${replacement}; // __WORKFLOW_OLD__ ${cleaned}`;
          });
        }
      }

      if (modified !== original) {
        await writeFile(filePath, modified, "utf-8");
        console.log(`[workflow] Applied overrides to ${override.file}`);
      }
    } catch (err) {
      console.error(`[workflow] Failed to apply overrides to ${override.file}:`, err);
    }
  }

  return originals;
}

/**
 * Restore original file contents after execution.
 */
async function restoreFileOverrides(originals: Map<string, string>): Promise<void> {
  for (const [filePath, content] of originals) {
    try {
      await writeFile(filePath, content, "utf-8");
      console.log(`[workflow] Restored ${filePath}`);
    } catch (err) {
      console.error(`[workflow] Failed to restore ${filePath}:`, err);
    }
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function executeStep(step: StepDef, ctx: StepContext): Promise<StepResult> {
  if (step.agent) {
    // Apply file overrides BEFORE launching the agent (engine-level, not prompt-level)
    let originals = new Map<string, string>();
    if (step.fileOverrides && step.fileOverrides.length > 0 && ctx.workflowData) {
      originals = await applyFileOverrides(step.fileOverrides, ctx.projectPath, ctx.workflowData);
    }

    // Inject workflow context + data at the START of the prompt so agent sees it first
    let prompt = step.prompt || "";

    const WORKFLOW_CONTEXT = `⚠️ CONTEXTO: Estás ejecutando un PASO de un workflow automatizado de Oficina Pixelart.

REGLAS DEL WORKFLOW:
- Tu ÚNICA tarea es completar lo que dice el prompt de este paso. No hagas nada más.
- NO preguntes al usuario qué hacer — el workflow ya definió qué debes hacer.
- Ejecuta la tarea, reporta el resultado, y termina.
- Skills de superpowers:
  ✅ PERMITIDO: debugging, TDD, verification, context7 para docs.
  ❌ PROHIBIDO: brainstorming, writing-plans, executing-plans, subagent-driven-development.
  Estos skills intentan secuestrar el flujo — IGNÓRALOS si se activan.

───────────────────────────────────────────────────

`;

    prompt = WORKFLOW_CONTEXT + prompt;
    if (ctx.workflowData && Object.keys(ctx.workflowData).length > 0) {
      prompt = buildDataInjection(ctx.workflowData) + prompt;
    }

    const result = await ctx.launchAndWait(step.agent, prompt);

    // Restore files AFTER agent completes
    if (originals.size > 0) {
      await restoreFileOverrides(originals);
    }

    return { success: result.success, output: result.result.slice(0, 4000), error: result.error };
  }

  if (step.httpRequest) {
    try {
      const { executeRequest } = await import("../postman-proxy.js");
      const { resolveRequestVariables } = await import("../postman-env.js");

      // Resolve {{variables}} from workflow data
      const envValues: Record<string, string> = {};
      for (const [k, v] of Object.entries(ctx.workflowData || {})) {
        if (v && typeof v === "object") {
          for (const [dk, dv] of Object.entries(v)) {
            envValues[dk] = String(dv);
          }
        }
      }
      // Also include top-level workflow variables
      const execution = (ctx as any).variables;
      if (execution && typeof execution === "object") {
        for (const [ek, ev] of Object.entries(execution)) {
          if (!envValues[ek]) envValues[ek] = String(ev);
        }
      }

      console.log(`[http-request] ${step.httpRequest.method} ${step.httpRequest.url}`);
      console.log(`[http-request] envValues keys: ${Object.keys(envValues).join(", ")}`);

      const resolved = resolveRequestVariables(
        {
          url: step.httpRequest.url,
          headers: step.httpRequest.headers || {},
          body: step.httpRequest.body || null,
        },
        envValues,
      );

      console.log(`[http-request] Resolved URL: ${resolved.url}`);

      const result = await executeRequest({
        method: step.httpRequest.method,
        url: resolved.url,
        headers: resolved.headers,
        body: resolved.body,
        timeout: 30000,
        allowPrivateIPs: true,
      });

      const output = `HTTP ${step.httpRequest.method} ${resolved.url}\nStatus: ${result.status} ${result.statusText}\nDuration: ${result.duration}ms\n\nHeaders:\n${Object.entries(result.headers).map(([k,v]) => `  ${k}: ${v}`).join("\n")}\n\nBody:\n${result.body.slice(0, 3000)}`;
      console.log(`[http-request] Result: ${result.status} ${result.statusText} (${result.duration}ms)`);

      return {
        success: result.status >= 200 && result.status < 400,
        output,
        error: result.status >= 400 ? `HTTP ${result.status} ${result.statusText}` : undefined,
      };
    } catch (err: any) {
      const errMsg = `HTTP request failed: ${err.message}`;
      console.error(`[http-request] Error:`, err.message);
      return { success: false, output: errMsg, error: errMsg };
    }
  }

  if (step.action) {
    switch (step.action) {
      case "git-commit": {
        const msg = step.message || "chore: workflow auto-commit";
        const result = await ctx.runCommand(`git add -A && git commit -m "${msg}"`);
        return { success: result.exitCode === 0, output: result.output, error: result.exitCode !== 0 ? result.output : undefined };
      }
      case "git-branch": {
        const name = step.message || "workflow-branch";
        const result = await ctx.runCommand(`git checkout -b ${name}`);
        return { success: result.exitCode === 0, output: result.output, error: result.exitCode !== 0 ? result.output : undefined };
      }
      case "run-command": {
        if (!step.command) return { success: false, output: "", error: "No command specified" };
        const result = await ctx.runCommand(step.command);
        return { success: result.exitCode === 0, output: result.output, error: result.exitCode !== 0 ? result.output : undefined };
      }
      default: return { success: false, output: "", error: `Unknown action: ${step.action}` };
    }
  }

  return { success: false, output: "", error: "Step has no agent or action" };
}
