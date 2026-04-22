import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod/v4";
import { randomBytes } from "crypto";
import { execSync } from "child_process";
import { getState } from "./state.js";
import { broadcast } from "./ws.js";
import { getAgentSessions, getAgentSession, launchAgent } from "./agent-process.js";
import { listMemoryFiles, addPendingLearning, getPendingLearnings, listWorkflows, parseWorkflowYaml, validateWorkflow, startWorkflow, getActiveWorkflows, createAgentBridge } from "./engine/index.js";
import type { LearningProposal, MemoryCategory, AsanaData } from "@oficina/shared";
import type { SessionDigest } from "./engine/session-digest.js";
import { searchDigests, readDigest } from "./engine/session-digest.js";

import { mkdir, writeFile, readFile } from "fs/promises";
import { existsSync, readFileSync } from "fs";
import { join } from "path";

// Asana data cache — persisted to disk so it survives server restarts
import { ASANA_CACHE_PATH } from "./data-paths.js";

let asanaDataCache: AsanaData | null = (() => {
  try {
    if (existsSync(ASANA_CACHE_PATH)) {
      return JSON.parse(readFileSync(ASANA_CACHE_PATH, "utf-8"));
    }
  } catch {}
  return null;
})();

export function getAsanaDataCache(): AsanaData | null { return asanaDataCache; }
export function setAsanaDataCacheDirectly(data: AsanaData): void { asanaDataCache = data; }

async function persistAsanaCache(data: AsanaData): Promise<void> {
  const dir = join(ASANA_CACHE_PATH, "..");
  if (!existsSync(dir)) await mkdir(dir, { recursive: true });
  await writeFile(ASANA_CACHE_PATH, JSON.stringify(data), "utf-8");
}
import yaml from "js-yaml";
import { GitHubClient, getRepoInfo } from "./github-api.js";
import { resolveToken } from "./github-auth.js";

async function getGitHubClient(projectPath: string): Promise<GitHubClient | null> {
  const token = await resolveToken(projectPath);
  if (!token) return null;
  try {
    const { owner, repo } = getRepoInfo(projectPath);
    return new GitHubClient(token, owner, repo);
  } catch {
    return null;
  }
}

/**
 * In-process MCP server that gives agents awareness of the office.
 * Agents can query the state of other agents, send notifications, etc.
 */
export function createOfficeMcpServer() {
  return createSdkMcpServer({
    name: "oficina-pixelart",
    version: "1.0.0",
    tools: [
      tool(
        "getOfficeAgents",
        "List all agents registered in the office and their current state (idle, working, done, failed). Use this to understand what other agents are available and what they're doing.",
        {},
        async () => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }
          const agents = Array.from(state.agents.values()).map((a) => ({
            id: a.id,
            name: a.name,
            state: a.state,
            role: a.role.split("\n")[0].slice(0, 200),
          }));
          return {
            content: [{ type: "text" as const, text: JSON.stringify(agents, null, 2) }],
          };
        }
      ),

      tool(
        "getActiveSessions",
        "List all currently active agent sessions with their status, prompt, and timing.",
        {},
        async () => {
          const sessions = getAgentSessions();
          return {
            content: [{ type: "text" as const, text: JSON.stringify(sessions, null, 2) }],
          };
        }
      ),

      tool(
        "notifyUser",
        "Send a notification message to the user's frontend UI. Use this for important alerts or status updates.",
        { message: z.string().describe("The notification message to display") },
        async (args) => {
          broadcast({
            type: "activity",
            event: "notification",
            agentId: "office-mcp",
            agentName: "Sistema",
            timestamp: new Date().toISOString(),
            toolName: "notifyUser",
            message: args.message,
          } as any);
          return {
            content: [{ type: "text" as const, text: `Notification sent: ${args.message}` }],
          };
        }
      ),

      tool(
        "getProjectInfo",
        "Get information about the connected project: name, path, and number of agents.",
        {},
        async () => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }
          return {
            content: [{
              type: "text" as const,
              text: JSON.stringify({
                name: state.name,
                path: state.path,
                agentCount: state.agents.size,
              }, null, 2),
            }],
          };
        }
      ),

      tool(
        "getProjectMemory",
        "Read all project memory files (project knowledge, decisions, preferences, agent-specific notes). Use this to access accumulated project knowledge before starting a task.",
        {},
        async () => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }
          const files = await listMemoryFiles(state.path);
          if (files.length === 0) {
            return { content: [{ type: "text" as const, text: "No memory files found." }] };
          }
          const summary = files.map((f) => `## ${f.filename}\n${f.content}`).join("\n\n---\n\n");
          return {
            content: [{ type: "text" as const, text: summary }],
          };
        }
      ),

      tool(
        "proposeMemory",
        "Propose new knowledge to be saved in project memory. The proposal will be queued for human review before being stored permanently.",
        {
          category: z.enum(["project", "decisions", "preferences", "agent"]).describe(
            "Memory category: 'project' for technical facts, 'decisions' for architectural choices, 'preferences' for coding style, 'agent' for agent-specific knowledge"
          ),
          content: z.string().describe("The knowledge to remember, written as a clear, concise statement"),
        },
        async (args) => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }

          const categoryToFile: Record<MemoryCategory, string> = {
            project: "project.md",
            decisions: "decisions.md",
            preferences: "preferences.md",
            agent: "agents/mcp-tool.md",
          };

          const proposal: LearningProposal = {
            id: randomBytes(6).toString("hex"),
            agentId: "mcp-tool",
            agentName: "Agent (via MCP)",
            category: args.category as MemoryCategory,
            targetFile: categoryToFile[args.category as MemoryCategory],
            content: args.content,
            createdAt: new Date().toISOString(),
            sessionPrompt: "Proposed via MCP tool",
          };

          addPendingLearning(state.path, proposal);

          const pendingCount = getPendingLearnings(state.path).length;
          broadcast({
            type: "memory:learning-ready",
            count: pendingCount,
            agentName: "Agent (via MCP)",
          });

          return {
            content: [{
              type: "text" as const,
              text: `Memory proposal queued for review (id: ${proposal.id}). Total pending: ${pendingCount}`,
            }],
          };
        }
      ),
      tool(
        "listWorkflows",
        "List all available workflows for the connected project. Returns name, description, trigger type, step count, and filename for each workflow.",
        {},
        async () => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }
          const workflows = await listWorkflows(state.path);
          if (workflows.length === 0) {
            return { content: [{ type: "text" as const, text: "No workflows found. Use createWorkflow to create one." }] };
          }
          return {
            content: [{ type: "text" as const, text: JSON.stringify(workflows, null, 2) }],
          };
        }
      ),

      tool(
        "getWorkflow",
        "Read the full YAML content of a specific workflow file.",
        {
          filename: z.string().describe("The workflow filename (e.g., 'my-workflow.yml')"),
        },
        async (args) => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }
          if (!/^[a-zA-Z0-9_\-]+\.ya?ml$/.test(args.filename)) {
            return { content: [{ type: "text" as const, text: "Invalid filename" }] };
          }
          try {
            const content = await readFile(
              join(state.path, ".claude/oficina/workflows", args.filename),
              "utf-8"
            );
            return { content: [{ type: "text" as const, text: content }] };
          } catch {
            return { content: [{ type: "text" as const, text: `Workflow file '${args.filename}' not found.` }] };
          }
        }
      ),

      tool(
        "createWorkflow",
        `Create or update a workflow YAML file for the connected project. Saved to .claude/oficina/workflows/ and editable visually in the Workflows tab.

CRITICAL RULES — follow these exactly:

NODE TYPES (3 types, never mix them):

1. DATA NODE — Collects user inputs. NO agent, NO action. Uses _meta.nodeType: "data".
   Variables defined at workflow level become the form fields.
   Auto-completes instantly when workflow runs — outputs all variables as data.

2. GATE NODE — Approval checkpoint. NO agent, NO action. Only has gate: block.
   Pauses workflow until user approves or rejects.

3. AGENT/ACTION NODE — Executes work. MUST have agent: or action:.
   Can reference data from previous steps via {{stepId.outputName}} in the prompt.

VARIABLE RESOLUTION:
- Workflow-level variables: {{variableName}} (e.g., {{phone}})
- Step output data: {{stepId.result}} or {{stepId.outputName}}
- Data node outputs ALL workflow variables as its data, accessible as {{datos.phone}}, {{datos.country}}, etc.
- The variables: block values are the DEFAULT values. Users edit them in the visual editor's DataNode before executing.
- Agent prompts MUST reference each variable individually (e.g., {{phone}}, {{country}}) — NOT as a single blob.

YAML FORMAT:
\`\`\`yaml
name: "Workflow Name"
description: "What this workflow does"
trigger: manual
variables:                     # These become the Data Node's form fields
  field1: "default value"
  field2: ""
steps:
  # DATA NODE — user fills in the form
  - id: datos
    _meta:
      nodeType: data           # REQUIRED for data nodes — NO agent, NO action
    outputs:
      - name: config
        description: "User configuration"

  # GATE NODE — user reviews before execution
  - id: revisar
    depends_on: [datos]
    gate:                      # REQUIRED for gate nodes — NO agent, NO action
      type: approval
      message: "Review the configuration before running"

  # AGENT NODE — executes with the collected data (reference EACH variable individually)
  - id: ejecutar
    agent: agent-name          # REQUIRED — must be a real agent ID from the project
    prompt: |
      Do the work with these values:
      - field1: {{field1}}
      - field2: {{field2}}
      Each {{variable}} gets replaced at runtime with the user's edited values from the DataNode.
    depends_on: [revisar]
\`\`\`

FOLDER ORGANIZATION:
- Workflows can be organized in subfolders for better management
- Use '/' in the filename to create subfolders (e.g., 'deploy/staging.yml', 'testing/e2e-login.yml')
- The UI groups workflows by folder with collapsible sections
- Ask the user if they want to organize in a specific folder

COMMON PATTERNS:
- E2E Test Runner: DataNode(test params) → Gate(review) → AgentNode(run test with params)
- Code Review: AgentNode(analyze) → Gate(approve) → AgentNode(apply fixes)
- Deployment: DataNode(env config) → AgentNode(build) → Gate(approve) → ActionNode(deploy command)

INTERNAL DATA MODEL (critical for correct YAML):
- DataNode fields use {key, value} pairs — NOT {name, value}
- The workflow variables: block keys MUST match the DataNode field keys exactly
- When the user edits a DataNode field in the visual editor, the key stays the same, only the value changes
- The agent prompt receives the resolved values at runtime via {{variableName}}

FILE OVERRIDES (critical for tests, configs, helpers):
When an agent step needs to use workflow values that are hardcoded in project files, use fileOverrides.
The ENGINE modifies the files BEFORE launching the agent and restores them AFTER — guaranteed, no LLM involved.

Example:
\`\`\`yaml
  - id: ejecutar
    agent: test-runner
    prompt: "Run the E2E test"
    depends_on: [revisar]
    fileOverrides:
      - file: "e2e/helpers.ts"                    # relative to project root
        mappings:
          TEST_PHONE: phone                        # fileVariable: workflowVariableKey
          TEST_PASSWORD: password
          TEST_COUNTRY: country
      - file: ".env.test"
        mappings:
          API_KEY: apiKey
\`\`\`

The engine will:
1. Read the file, find each variable (supports export const X = "val", X: "val", etc.)
2. Replace with the workflow value + add // __WORKFLOW_OLD__ original comment
3. Launch the agent
4. After agent finishes, restore the original file contents

ALWAYS use fileOverrides when the agent needs to run a test/script that reads from config files.
Ask the user which file contains the variables if you're not sure.

ENGINE HANDLES AUTOMATICALLY (do NOT try to solve these in the YAML):
- File overrides: The engine modifies and restores files automatically via fileOverrides — no prompt instructions needed.
- Data priority: The engine also injects workflow data into agent prompts as a fallback.
- Data flow: DataNode outputs are automatically available to all downstream steps.
- Gate-only steps: Steps with only a gate: block (no agent/action) are handled directly by the engine.
- Variable resolution: {{variableName}} is resolved automatically at runtime.

NEVER:
- Put agent: or action: on a data node (nodeType: data)
- Put agent: or action: on a gate-only node
- Use agent: "helper" — always use real agent IDs from the project
- Forget depends_on — steps without it run in parallel
- Forget _meta.nodeType: "data" on data nodes
- Use {{datos.config}} as a blob — reference each variable individually ({{phone}}, {{country}}, etc.)
- Use field "name" property — DataNode fields use "key" and "value" properties`,
        {
          filename: z.string().describe("Filename for the workflow (e.g., 'e2e-recharge.yml' or 'deploy/staging.yml'). Must end in .yml or .yaml. Supports subfolders with '/' to organize workflows."),
          content: z.string().describe("The full YAML content of the workflow"),
        },
        async (args) => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }
          if (!/^[a-zA-Z0-9_\-\/]+\.ya?ml$/.test(args.filename) || args.filename.includes("..") || args.filename.startsWith("/")) {
            return { content: [{ type: "text" as const, text: "Invalid filename. Use alphanumeric, hyphens, underscores, and '/' for subfolders, with .yml/.yaml extension." }] };
          }
          try {
            const wf = parseWorkflowYaml(args.content);
            if (!wf.name || !wf.steps || wf.steps.length === 0) {
              return { content: [{ type: "text" as const, text: "Invalid workflow: must have 'name' and at least one step." }] };
            }
            const errors = validateWorkflow(wf);
            if (errors.length > 0) {
              return { content: [{ type: "text" as const, text: `Validation errors:\n${errors.join("\n")}` }] };
            }
            const { dirname } = await import("path");
            const filePath = join(state.path, ".claude/oficina/workflows", args.filename);
            await mkdir(dirname(filePath), { recursive: true });
            await writeFile(filePath, args.content, "utf-8");
            broadcast({
              type: "activity",
              event: "workflow-created",
              agentId: "office-mcp",
              agentName: "Sistema",
              timestamp: new Date().toISOString(),
              toolName: "createWorkflow",
              message: `Workflow '${wf.name}' saved as ${args.filename}`,
            } as any);
            return {
              content: [{ type: "text" as const, text: `Workflow '${wf.name}' saved to .claude/oficina/workflows/${args.filename}. It has ${wf.steps.length} steps. You can edit it visually in the Workflows tab.` }],
            };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),

      tool(
        "runWorkflow",
        `Execute a workflow by filename. The workflow runs asynchronously — agent steps launch real agents, gate steps pause for user approval in the Workflows tab.
Returns the execution ID so you can tell the user to monitor progress in the Workflows tab.
You can optionally override workflow variable values (e.g., to pre-fill form fields). If not provided, default values from the YAML are used.`,
        {
          filename: z.string().describe("The workflow filename (e.g., 'e2e-recharge.yml')"),
          variables: z.record(z.string(), z.string()).optional().describe("Optional variable overrides (key-value pairs). If not provided, defaults from YAML are used."),
        },
        async (args) => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }
          try {
            const launchAndWait = createAgentBridge(state.path, launchAgent, getAgentSession);
            const execution = await startWorkflow(state.path, args.filename, args.variables || {}, broadcast, launchAndWait);
            return {
              content: [{
                type: "text" as const,
                text: `Workflow started! Execution ID: ${execution.id}\nWorkflow: ${execution.workflowName}\nStatus: ${execution.status}\nSteps: ${execution.steps.length}\n\nEl usuario puede monitorear el progreso en la pestaña Workflows. Si hay gates de aprobación, el usuario debe aprobarlos desde ahí.`,
              }],
            };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error starting workflow: ${err.message}` }] };
          }
        }
      ),

      tool(
        "getWorkflowStatus",
        "Get the status of all currently active workflow executions. Shows which steps have completed, which are running, and which are waiting.",
        {},
        async () => {
          const active = getActiveWorkflows();
          if (active.length === 0) {
            return { content: [{ type: "text" as const, text: "No active workflows running." }] };
          }
          return {
            content: [{ type: "text" as const, text: JSON.stringify(active, null, 2) }],
          };
        }
      ),

      tool(
        "listPullRequests",
        "List open/closed/all pull requests for the current project repository. Use this to see what PRs exist, their status, review state, and CI checks.",
        {
          state: z.enum(["open", "closed", "all"]).default("open"),
          limit: z.number().default(10),
        },
        async (args) => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }

          // Try GitHub API first
          const client = await getGitHubClient(state.path);
          if (client) {
            try {
              const result = await client.listPullRequests(args.state, 1, args.limit);
              return { content: [{ type: "text" as const, text: JSON.stringify(result.items, null, 2) }] };
            } catch {
              // fall through to gh CLI
            }
          }

          // Fallback to gh CLI
          try {
            const result = execSync(
              `gh pr list --json number,title,author,state,createdAt,headRefName,baseRefName,isDraft,reviewDecision,additions,deletions,changedFiles --limit ${args.limit} --state ${args.state}`,
              { cwd: state.path, encoding: "utf-8" }
            );
            return { content: [{ type: "text" as const, text: result }] };
          } catch (err: any) {
            const msg = err.message || String(err);
            if (msg.includes("not found") || msg.includes("ENOENT")) {
              return { content: [{ type: "text" as const, text: "Error: gh CLI not installed. Install it from https://cli.github.com/" }] };
            }
            if (msg.includes("not a git repository")) {
              return { content: [{ type: "text" as const, text: "Error: not a git repository" }] };
            }
            if (msg.includes("auth")) {
              return { content: [{ type: "text" as const, text: "Error: not authenticated with GitHub. Run 'gh auth login' first." }] };
            }
            return { content: [{ type: "text" as const, text: `Error running gh: ${msg}` }] };
          }
        }
      ),

      tool(
        "getPullRequest",
        "Get detailed information about a specific pull request including description, reviews, comments, files changed, and CI status. Use this to understand what a PR does, assess risks, or review changes.",
        {
          number: z.number().describe("The PR number"),
        },
        async (args) => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }

          // Try GitHub API first
          const client = await getGitHubClient(state.path);
          if (client) {
            try {
              const pr = await client.getPullRequest(args.number);
              return { content: [{ type: "text" as const, text: JSON.stringify(pr, null, 2) }] };
            } catch {
              // fall through to gh CLI
            }
          }

          // Fallback to gh CLI
          try {
            const result = execSync(
              `gh pr view ${args.number} --json number,title,body,author,state,createdAt,headRefName,baseRefName,reviewDecision,statusCheckRollup,reviews,comments,files,additions,deletions,changedFiles`,
              { cwd: state.path, encoding: "utf-8" }
            );
            return { content: [{ type: "text" as const, text: result }] };
          } catch (err: any) {
            const msg = err.message || String(err);
            if (msg.includes("not found") || msg.includes("ENOENT")) {
              return { content: [{ type: "text" as const, text: "Error: gh CLI not installed. Install it from https://cli.github.com/" }] };
            }
            if (msg.includes("Could not resolve")) {
              return { content: [{ type: "text" as const, text: `Error: PR #${args.number} not found` }] };
            }
            if (msg.includes("auth")) {
              return { content: [{ type: "text" as const, text: "Error: not authenticated with GitHub. Run 'gh auth login' first." }] };
            }
            return { content: [{ type: "text" as const, text: `Error running gh: ${msg}` }] };
          }
        }
      ),

      tool(
        "getPullRequestDiff",
        "Get the full diff of a pull request. Use this to see exactly what code changed, analyze risks, review for bugs, or explain changes.",
        {
          number: z.number().describe("The PR number"),
          file: z.string().optional().describe("Optional: filter diff to a specific file path"),
        },
        async (args) => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: "No project connected" }] };
          }
          try {
            let diff = execSync(
              `gh pr diff ${args.number}`,
              { cwd: state.path, encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 }
            );

            // Filter to specific file if requested
            if (args.file) {
              const lines = diff.split("\n");
              const filtered: string[] = [];
              let inTargetFile = false;
              for (const line of lines) {
                if (line.startsWith("diff --git")) {
                  inTargetFile = line.includes(` a/${args.file}`) || line.includes(` b/${args.file}`);
                }
                if (inTargetFile) {
                  filtered.push(line);
                }
              }
              diff = filtered.length > 0
                ? filtered.join("\n")
                : `No changes found for file: ${args.file}`;
            }

            // Truncate if too large
            const MAX_CHARS = 50000;
            if (diff.length > MAX_CHARS) {
              diff = diff.slice(0, MAX_CHARS) + `\n\n... [truncated — diff is ${diff.length} chars, showing first ${MAX_CHARS}]`;
            }

            return { content: [{ type: "text" as const, text: diff }] };
          } catch (err: any) {
            const msg = err.message || String(err);
            if (msg.includes("not found") || msg.includes("ENOENT")) {
              return { content: [{ type: "text" as const, text: "Error: gh CLI not installed. Install it from https://cli.github.com/" }] };
            }
            if (msg.includes("Could not resolve")) {
              return { content: [{ type: "text" as const, text: `Error: PR #${args.number} not found` }] };
            }
            if (msg.includes("auth")) {
              return { content: [{ type: "text" as const, text: "Error: not authenticated with GitHub. Run 'gh auth login' first." }] };
            }
            return { content: [{ type: "text" as const, text: `Error running gh: ${msg}` }] };
          }
        }
      ),

      // ─── Git Operations (accessible from chat) ──────────

      tool(
        "getGitStatus",
        "Get the current git status: branch name, uncommitted files (modified, added, deleted, untracked). Use this to understand the current state of the repository.",
        {},
        async () => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };
          try {
            const branch = execSync("git branch --show-current", { cwd: state.path, encoding: "utf-8" }).trim();
            const status = execSync("git status --porcelain", { cwd: state.path, encoding: "utf-8" });
            const files = status.trim().split("\n").filter(Boolean).map(line => ({
              status: line.slice(0, 2).trim(),
              path: line.slice(3),
            }));
            return { content: [{ type: "text" as const, text: JSON.stringify({ branch, clean: files.length === 0, files }, null, 2) }] };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),

      tool(
        "getGitLog",
        "Get recent git commit history. Use this to understand what changed recently in the repository.",
        {
          limit: z.number().default(15).describe("Number of commits to show"),
          file: z.string().optional().describe("Optional: filter commits to a specific file path"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };
          try {
            const fileArg = args.file ? ` -- "${args.file}"` : "";
            const log = execSync(
              `git log --oneline --no-decorate -n ${args.limit}${fileArg}`,
              { cwd: state.path, encoding: "utf-8" }
            );
            return { content: [{ type: "text" as const, text: log || "No commits found" }] };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),

      tool(
        "gitCreateBranch",
        "Create a new git branch and optionally switch to it. Use this when the user wants to start working on a new feature or fix.",
        {
          name: z.string().describe("Branch name (e.g., 'feature/add-login', 'fix/header-bug')"),
          checkout: z.boolean().default(true).describe("Switch to the new branch after creating it"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };
          try {
            if (args.checkout) {
              execSync(`git checkout -b "${args.name}"`, { cwd: state.path, encoding: "utf-8" });
            } else {
              execSync(`git branch "${args.name}"`, { cwd: state.path, encoding: "utf-8" });
            }
            return { content: [{ type: "text" as const, text: `Branch '${args.name}' created${args.checkout ? " and checked out" : ""}` }] };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),

      tool(
        "gitCheckout",
        "Switch to an existing git branch.",
        {
          branch: z.string().describe("Branch name to switch to"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };
          try {
            execSync(`git checkout "${args.branch}"`, { cwd: state.path, encoding: "utf-8" });
            return { content: [{ type: "text" as const, text: `Switched to branch '${args.branch}'` }] };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),

      tool(
        "createPullRequest",
        "Create a new pull request on GitHub. Use this after commits are pushed to create a PR for review.",
        {
          title: z.string().describe("PR title"),
          body: z.string().default("").describe("PR description/body"),
          base: z.string().default("main").describe("Base branch to merge into"),
          draft: z.boolean().default(false).describe("Create as draft PR"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };
          try {
            // Push current branch first (always needed regardless of API path)
            const branch = execSync("git branch --show-current", { cwd: state.path, encoding: "utf-8" }).trim();
            execSync(`git push -u origin "${branch}"`, { cwd: state.path, encoding: "utf-8" });

            // Try GitHub API first
            const client = await getGitHubClient(state.path);
            if (client) {
              try {
                const pr = await client.createPullRequest(args.title, branch, args.base, args.body, args.draft);
                return { content: [{ type: "text" as const, text: `PR created: ${pr.html_url}` }] };
              } catch {
                // fall through to gh CLI
              }
            }

            // Fallback to gh CLI
            const draftFlag = args.draft ? "--draft" : "";
            const result = execSync(
              `gh pr create --title "${args.title.replace(/"/g, '\\"')}" --body "${args.body.replace(/"/g, '\\"')}" --base "${args.base}" ${draftFlag}`,
              { cwd: state.path, encoding: "utf-8" }
            );
            return { content: [{ type: "text" as const, text: `PR created: ${result.trim()}` }] };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),

      tool(
        "searchCode",
        "Search for patterns in the project codebase. Returns matching file paths and line content. Use this to find functions, classes, imports, or any code pattern.",
        {
          pattern: z.string().describe("Search pattern (regex supported)"),
          fileGlob: z.string().optional().describe("Optional file pattern filter (e.g., '*.ts', '**/*.tsx')"),
          maxResults: z.number().default(20).describe("Maximum number of results"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };
          try {
            const globArg = args.fileGlob ? `--glob "${args.fileGlob}"` : "";
            const result = execSync(
              `rg --no-heading --line-number --max-count ${args.maxResults} ${globArg} "${args.pattern.replace(/"/g, '\\"')}"`,
              { cwd: state.path, encoding: "utf-8", maxBuffer: 5 * 1024 * 1024 }
            );
            const truncated = result.length > 10000 ? result.slice(0, 10000) + "\n... (truncated)" : result;
            return { content: [{ type: "text" as const, text: truncated || "No matches found" }] };
          } catch (err: any) {
            if (err.status === 1) return { content: [{ type: "text" as const, text: "No matches found" }] };
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),

      tool(
        "getFileTree",
        "Get the file/directory structure of the project. Use this to understand the project layout.",
        {
          path: z.string().default(".").describe("Subdirectory to list (relative to project root)"),
          depth: z.number().default(3).describe("Maximum directory depth"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };
          try {
            const targetPath = join(state.path, args.path);
            const result = execSync(
              `find "${targetPath}" -maxdepth ${args.depth} -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*/dist/*" | sort`,
              { cwd: state.path, encoding: "utf-8", maxBuffer: 2 * 1024 * 1024 }
            );
            // Make paths relative
            const relative = result.replace(new RegExp(state.path + "/", "g"), "");
            const truncated = relative.length > 10000 ? relative.slice(0, 10000) + "\n... (truncated)" : relative;
            return { content: [{ type: "text" as const, text: truncated }] };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),
      // ─── Agent Management Tools ──────────────────────────

      tool(
        "readAgent",
        "Read the full .md file of an existing agent. Use this before updating an agent to understand its current configuration.",
        {
          agentId: z.string().describe("Agent ID (filename without .md, e.g., 'code-reviewer', 'test-runner')"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };
          const filePath = join(state.path, ".claude", "agents", `${args.agentId}.md`);
          try {
            const content = await readFile(filePath, "utf-8");
            return { content: [{ type: "text" as const, text: content }] };
          } catch {
            return { content: [{ type: "text" as const, text: `Agent '${args.agentId}' not found at ${filePath}` }] };
          }
        }
      ),

      tool(
        "createAgent",
        `Create a new professional agent .md file in .claude/agents/. The content MUST follow the professional agent template structure. Quality checklist is enforced — missing sections generate warnings.

REQUIRED STRUCTURE (in order):
1. YAML frontmatter: description with examples, model, color, memory
2. Identity: Role definition, what makes this agent unique
3. Tools: Specific tools this agent uses (MCP tools, CLI commands, skills)
4. Process: Step-by-step phases (typically: Phase 1 Investigation → Phase 2 Execution)
5. Rules: Project-specific constraints this agent must follow
6. Output format: What the agent produces and in what format
7. Stop signals: When to stop and ask the user
8. Completion: What to do when done (reportActivity, memory updates)

PROFESSIONAL AGENT TEMPLATE (adapt to the agent's specialty):
---
description: "[Role] — [what it does]. [When to use with examples]"
model: sonnet
color: [green|yellow|blue|red|purple|cyan]
memory: project
---

# [Agent Name]

[1-2 sentences: who you are and your core mission]

## Your Role
- [Primary responsibility]
- [Secondary responsibility]
- [What you DON'T do — boundaries]

## Tools
[List specific tools: MCP tools, CLI commands, skills to consult]

## Process

### Phase 1: Investigation (MANDATORY)
[Steps to understand the task before acting]

### Phase 2: Execution (ONLY after approval)
[Steps to execute, in order of dependency]

## Rules
[Project-specific constraints — from CLAUDE.md, conventions, etc.]

## Output Format
[What the agent produces — template, checklist, report format]

## Stop Signals
[When to STOP and ask the user — ambiguity, risk, scope creep]

## On Completion
[reportActivity, memory updates, what to leave for the user]`,
        {
          agentId: z.string().describe("Agent ID (will be the filename, e.g., 'test-runner', 'code-reviewer')"),
          content: z.string().describe("Full markdown content following the professional agent template above"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };

          const agentsDir = join(state.path, ".claude", "agents");
          const filePath = join(agentsDir, `${args.agentId}.md`);

          try {
            await mkdir(agentsDir, { recursive: true });

            // Check if already exists
            try {
              await readFile(filePath, "utf-8");
              return { content: [{ type: "text" as const, text: `Agent '${args.agentId}' already exists. Use updateAgent to modify it.` }] };
            } catch {}

            // Quality validation — warn but don't block
            const warnings: string[] = [];
            if (!args.content.startsWith("---")) warnings.push("Missing YAML frontmatter (---). Agent won't have metadata.");
            if (!args.content.includes("description:")) warnings.push("Missing 'description:' in frontmatter. Agent discovery will be poor.");
            const lowerContent = args.content.toLowerCase();
            if (!lowerContent.includes("## ") || args.content.split("## ").length < 4) warnings.push("Too few sections. Professional agents need: Role, Tools, Process, Rules, Output, Stop Signals.");
            if (!lowerContent.includes("phase") && !lowerContent.includes("fase") && !lowerContent.includes("step") && !lowerContent.includes("paso")) warnings.push("No phased process detected. Agents should have Investigation → Execution phases.");
            if (!lowerContent.includes("stop") && !lowerContent.includes("deten") && !lowerContent.includes("espera")) warnings.push("No stop signals. Agent should know when to pause and ask the user.");
            if (!lowerContent.includes("reportactivity") && !lowerContent.includes("report")) warnings.push("No completion reporting. Agent should call reportActivity when done.");
            if (args.content.length < 500) warnings.push(`Agent definition is short (${args.content.length} chars). Professional agents are typically 2000+ chars.`);

            await writeFile(filePath, args.content, "utf-8");

            // Re-scan and broadcast
            const { scanProject, scanBuiltInAgents } = await import("./scanner.js");
            const projectMetas = await scanProject(state.path);
            const builtInMetas = await scanBuiltInAgents();
            const metas = [...builtInMetas, ...projectMetas];
            const { agentsFromMeta } = await import("./state.js");
            state.agents = agentsFromMeta(metas);
            for (const agent of state.agents.values()) {
              broadcast({ type: "agent:discovered", agent } as any);
            }

            // Analyze agent profile and add to office config
            try {
              const { analyzeAgent } = await import("./agent-analyzer.js");
              const { readOfficeConfig, writeOfficeConfig } = await import("./office-config.js");
              const config = await readOfficeConfig(state.path);
              if (config) {
                config.agentProfiles[args.agentId] = await analyzeAgent(state.path, args.agentId);
                config.updatedAt = new Date().toISOString();
                await writeOfficeConfig(state.path, config);
              }
            } catch (profileErr) {
              console.error(`[mcp] Failed to create agent profile:`, profileErr);
            }

            // Sync workspace sections from agent content
            let wsInfo = "";
            try {
              const { syncWorkspaceFromAgent } = await import("./workspace-manager.js");
              const { added, updated } = await syncWorkspaceFromAgent(state.path, args.agentId, args.content);
              if (added.length > 0 || updated.length > 0) {
                const parts: string[] = [];
                if (added.length > 0) parts.push(`sections created: ${added.join(", ")}`);
                if (updated.length > 0) parts.push(`triggers updated: ${updated.join(", ")}`);
                wsInfo = `\nWorkspace synced (${parts.join("; ")}).`;
              } else {
                wsInfo = "\nWorkspace initialized with default sections.";
              }
            } catch (wsErr) {
              console.error(`[mcp] Failed to sync workspace:`, wsErr);
            }

            const warningText = warnings.length > 0
              ? `\n\n⚠️ Quality warnings (${warnings.length}):\n${warnings.map(w => `- ${w}`).join("\n")}\n\nConsider using updateAgent to address these. Use readAgent('project-architect') for reference of a well-structured agent.`
              : "\n\n✅ Agent passes all quality checks.";

            return { content: [{ type: "text" as const, text: `Agent '${args.agentId}' created at .claude/agents/${args.agentId}.md${wsInfo}${warningText}` }] };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error creating agent: ${err.message}` }] };
          }
        }
      ),

      tool(
        "updateAgent",
        "Update an existing agent .md file. Use readAgent first to see current content, then provide the full updated content. The same quality standards as createAgent apply — missing sections generate warnings.",
        {
          agentId: z.string().describe("Agent ID (filename without .md)"),
          content: z.string().describe("Full updated markdown content including YAML frontmatter"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };

          const filePath = join(state.path, ".claude", "agents", `${args.agentId}.md`);

          try {
            // Verify it exists
            await readFile(filePath, "utf-8");

            // Quality validation
            const warnings: string[] = [];
            if (!args.content.startsWith("---")) warnings.push("Missing YAML frontmatter.");
            const lowerContent = args.content.toLowerCase();
            if (!lowerContent.includes("## ") || args.content.split("## ").length < 4) warnings.push("Too few sections for a professional agent.");
            if (args.content.length < 500) warnings.push(`Agent definition is short (${args.content.length} chars).`);

            await writeFile(filePath, args.content, "utf-8");

            // Re-scan and broadcast update
            const { scanProject, scanBuiltInAgents } = await import("./scanner.js");
            const projectMetas = await scanProject(state.path);
            const builtInMetas = await scanBuiltInAgents();
            const metas = [...builtInMetas, ...projectMetas];
            const { agentsFromMeta } = await import("./state.js");
            state.agents = agentsFromMeta(metas);

            // Re-analyze agent profile and update office config
            try {
              const { analyzeAgent } = await import("./agent-analyzer.js");
              const { readOfficeConfig, writeOfficeConfig } = await import("./office-config.js");
              const config = await readOfficeConfig(state.path);
              if (config) {
                config.agentProfiles[args.agentId] = await analyzeAgent(state.path, args.agentId);
                config.updatedAt = new Date().toISOString();
                await writeOfficeConfig(state.path, config);
              }
            } catch (profileErr) {
              console.error(`[mcp] Failed to update agent profile:`, profileErr);
            }

            broadcast({ type: "agent:updated", agentId: args.agentId, agentName: args.agentId, hasActiveSession: false } as any);

            // Sync workspace sections from updated agent content
            let wsInfo = "";
            try {
              const { syncWorkspaceFromAgent } = await import("./workspace-manager.js");
              const { added, updated } = await syncWorkspaceFromAgent(state.path, args.agentId, args.content);
              if (added.length > 0 || updated.length > 0) {
                const parts: string[] = [];
                if (added.length > 0) parts.push(`new sections: ${added.join(", ")}`);
                if (updated.length > 0) parts.push(`triggers updated: ${updated.join(", ")}`);
                wsInfo = `\nWorkspace synced (${parts.join("; ")}).`;
              }
            } catch (wsErr) {
              console.error(`[mcp] Failed to sync workspace on update:`, wsErr);
            }

            const warningText = warnings.length > 0
              ? `\n\n⚠️ Quality warnings: ${warnings.join("; ")}`
              : "";

            return { content: [{ type: "text" as const, text: `Agent '${args.agentId}' updated successfully.${wsInfo}${warningText}` }] };
          } catch (err: any) {
            if (err.code === "ENOENT") {
              return { content: [{ type: "text" as const, text: `Agent '${args.agentId}' not found. Use createAgent to create it.` }] };
            }
            return { content: [{ type: "text" as const, text: `Error updating agent: ${err.message}` }] };
          }
        }
      ),

      // ─── API Panel: HTTP Request Tool ───────────────
      tool(
        "sendHttpRequest",
        "Execute an HTTP request and return the full response. Use this to test APIs, call endpoints, verify services. The request is executed server-side and the result is shown in the API Panel. Supports Postman-style {{variable}} placeholders.",
        {
          method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]).describe("HTTP method"),
          url: z.string().describe("Full URL (supports {{variable}} placeholders)"),
          headers: z.record(z.string(), z.string()).optional().describe("Request headers as key-value pairs"),
          body: z.string().optional().describe("Request body (for POST/PUT/PATCH)"),
          envValues: z.record(z.string(), z.string()).optional().describe("Environment variables to resolve {{placeholders}}"),
          allowPrivateIPs: z.boolean().default(true).describe("Allow requests to localhost/private IPs (default: true for local APIs)"),
        },
        async (args) => {
          try {
            const { executeRequest } = await import("./postman-proxy.js");
            const { resolveRequestVariables } = await import("./postman-env.js");

            const headers: Record<string, string> = (args.headers || {}) as Record<string, string>;
            const envVals: Record<string, string> = (args.envValues || {}) as Record<string, string>;

            const resolved = resolveRequestVariables(
              { url: args.url, headers, body: args.body || null },
              envVals,
            );

            const requestId = `mcp-${Date.now().toString(36)}`;
            broadcast({ type: "api:request-started", requestId, url: resolved.url, method: args.method } as any);

            const result = await executeRequest({
              method: args.method,
              url: resolved.url,
              headers: resolved.headers,
              body: resolved.body,
              timeout: 30000,
              allowPrivateIPs: args.allowPrivateIPs ?? true,
            });

            broadcast({ type: "api:request-completed", requestId, status: result.status, duration: result.duration, bodyPreview: result.body.slice(0, 200) } as any);

            // Truncate body for context window
            const bodyPreview = result.body.length > 2000
              ? result.body.slice(0, 2000) + `\n\n[...truncated, ${result.body.length} bytes total]`
              : result.body;

            return {
              content: [{
                type: "text" as const,
                text: `HTTP ${args.method} ${resolved.url}\nStatus: ${result.status} ${result.statusText}\nDuration: ${result.duration}ms | Size: ${result.size} bytes\n\nHeaders:\n${Object.entries(result.headers).map(([k, v]) => `  ${k}: ${v}`).join("\n")}\n\nBody:\n${bodyPreview}`,
              }],
            };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `HTTP request failed: ${err.message}` }] };
          }
        }
      ),

      tool(
        "listPostmanCollections",
        "List all Postman collections available in the workspace. Use this to browse APIs, find endpoints, and understand what's available before making requests.",
        {},
        async () => {
          try {
            const apiKey = process.env.POSTMAN_API_KEY;
            if (!apiKey) return { content: [{ type: "text" as const, text: "POSTMAN_API_KEY not configured" }] };

            const res = await fetch("https://api.getpostman.com/collections", {
              headers: { "X-Api-Key": apiKey },
            });
            const data: any = await res.json();
            const collections = (data.collections || []).map((c: any) =>
              `- ${c.name} (uid: ${c.uid})`
            ).join("\n");

            return { content: [{ type: "text" as const, text: `Postman Collections:\n${collections || "Ninguna encontrada"}` }] };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),

      tool(
        "getPostmanCollection",
        "Get the full structure of a Postman collection — all folders, requests, methods, and URLs. Use the UID from listPostmanCollections.",
        {
          collectionUid: z.string().describe("Collection UID (from listPostmanCollections)"),
        },
        async (args) => {
          try {
            const apiKey = process.env.POSTMAN_API_KEY;
            if (!apiKey) return { content: [{ type: "text" as const, text: "POSTMAN_API_KEY not configured" }] };

            const res = await fetch(`https://api.getpostman.com/collections/${args.collectionUid}`, {
              headers: { "X-Api-Key": apiKey },
            });
            const data: any = await res.json();
            if (!data.collection) return { content: [{ type: "text" as const, text: "Collection not found" }] };

            const formatItems = (items: any[], depth = 0): string => {
              return items.map((item: any) => {
                const indent = "  ".repeat(depth);
                if (item.item) {
                  return `${indent}📁 ${item.name}\n${formatItems(item.item, depth + 1)}`;
                }
                const method = item.request?.method || "GET";
                const url = typeof item.request?.url === "string" ? item.request.url : item.request?.url?.raw || "";
                return `${indent}${method} ${item.name} → ${url}`;
              }).join("\n");
            };

            const tree = formatItems(data.collection.item || []);
            const desc = data.collection.info?.description || "";
            return {
              content: [{
                type: "text" as const,
                text: `Collection: ${data.collection.info?.name}\n${desc ? `Description: ${desc}\n` : ""}\n${tree}`,
              }],
            };
          } catch (err: any) {
            return { content: [{ type: "text" as const, text: `Error: ${err.message}` }] };
          }
        }
      ),

      // ─── Activity Log Tools ─────────────────────────
      tool(
        "reportActivity",
        "Write an entry to the daily activity log. Called by agents when they complete work.",
        { actor: z.string().optional().describe("Agent ID, e.g. 'asana-pm'. Defaults to 'agent'"), summary: z.string().describe("1-2 line summary of what was done"), detail: z.any().optional(), status: z.enum(["success","partial","error"]).optional(), pending: z.array(z.string()).optional() },
        async (args) => {
          const { writeEntry } = await import("./activity-log.js");
          const { actor, ...rest } = args;
          const entry = await writeEntry({ actor: actor || "agent", type: "report", ...rest });
          broadcast({ type: "activity:new-entry", entry } as any);
          return { content: [{ type: "text" as const, text: `Activity logged: ${args.summary}` }] };
        }
      ),
      tool(
        "getActivityDigest",
        "Get a compact summary of recent office activity for context.",
        { hours: z.number().optional().describe("Hours to look back, default 8"), date: z.string().optional().describe("YYYY-MM-DD, default today") },
        async (args) => {
          const { generateDigest } = await import("./activity-log.js");
          const digest = await generateDigest(args.hours, args.date);
          return { content: [{ type: "text" as const, text: digest }] };
        }
      ),
      tool(
        "getActivityLog",
        "Read the complete activity log for a given day.",
        { date: z.string().optional().describe("YYYY-MM-DD, default today") },
        async (args) => {
          const { readLog } = await import("./activity-log.js");
          const events = await readLog(args.date);
          return { content: [{ type: "text" as const, text: JSON.stringify(events, null, 2) }] };
        }
      ),

      // ─── Asana Data Tool ────────────────────────
      tool(
        "setAsanaData",
        "Update the structured Asana dashboard data. Called by asana-pm after generating a report. NOTE: The dashboard also has a direct API refresh (/api/asana/refresh) that builds data without the agent. This tool is a supplementary path.",
        {
          data: z.object({
            user: z.object({ name: z.string(), gid: z.string() }),
            tasks: z.array(z.object({
              gid: z.string().describe("Real Asana task GID (numeric string)"),
              name: z.string(),
              project: z.string(),
              section: z.string(),
              assignee: z.string(),
              assigneeGid: z.string(),
              dueOn: z.string().nullable(),
              urgency: z.enum(["overdue", "this_week", "on_time", "no_date"]),
            })),
            teamSummary: z.array(z.object({ name: z.string(), total: z.number(), overdue: z.number() })),
            updatedAt: z.number(),
          }),
        },
        async (args) => {
          // Validate the data before caching
          if (!args.data?.tasks || !Array.isArray(args.data.tasks)) {
            return { content: [{ type: "text" as const, text: "Error: data.tasks must be an array" }] };
          }
          asanaDataCache = args.data;
          persistAsanaCache(args.data).catch(() => {});
          broadcast({ type: "asana:data", payload: args.data } as any);
          return { content: [{ type: "text" as const, text: `Asana dashboard updated with ${args.data.tasks.length} tasks` }] };
        }
      ),

      // ─── Johnny Workspace Tools ─────────────────
      tool("addNote", "Add a note to Johnny's workspace.",
        { text: z.string(), space: z.enum(["ops","user"]).describe("ops=automatic, user=dictated by user"), tags: z.array(z.string()).optional() },
        async (args) => { const ws = await import("./johnny-workspace.js"); const id = await ws.addNote(args); broadcast({ type: "johnny:workspace-update", space: args.space, kind: "note" } as any); return { content: [{ type: "text" as const, text: `Note added (${id})` }] }; }
      ),
      tool("getNotes", "Get notes from Johnny's workspace.",
        { space: z.enum(["ops","user"]).optional() },
        async (args) => { const ws = await import("./johnny-workspace.js"); const notes = await ws.getNotes(args); return { content: [{ type: "text" as const, text: JSON.stringify(notes, null, 2) }] }; }
      ),
      tool("deleteNote", "Delete a note from Johnny's workspace.",
        { id: z.string() },
        async (args) => { const ws = await import("./johnny-workspace.js"); await ws.deleteNote(args); return { content: [{ type: "text" as const, text: "Note deleted" }] }; }
      ),
      tool("addReminder", "Add a reminder to Johnny's workspace.",
        { text: z.string(), triggerAt: z.string().describe("ISO 8601 datetime for when to remind"), space: z.enum(["ops","user"]) },
        async (args) => { const ws = await import("./johnny-workspace.js"); const id = await ws.addReminder(args); broadcast({ type: "johnny:workspace-update", space: args.space, kind: "reminder" } as any); return { content: [{ type: "text" as const, text: `Reminder set for ${args.triggerAt} (${id})` }] }; }
      ),
      tool("getReminders", "Get reminders from Johnny's workspace.",
        { space: z.enum(["ops","user"]).optional(), activeOnly: z.boolean().optional() },
        async (args) => { const ws = await import("./johnny-workspace.js"); const reminders = await ws.getReminders(args); return { content: [{ type: "text" as const, text: JSON.stringify(reminders, null, 2) }] }; }
      ),
      tool("resolveReminder", "Mark a reminder as resolved.",
        { id: z.string() },
        async (args) => { const ws = await import("./johnny-workspace.js"); await ws.resolveReminder(args); return { content: [{ type: "text" as const, text: "Reminder resolved" }] }; }
      ),
      tool("addPendingDecision", "Record a pending decision that needs resolution.",
        { text: z.string(), context: z.string().optional() },
        async (args) => { const ws = await import("./johnny-workspace.js"); const id = await ws.addPendingDecision(args); broadcast({ type: "johnny:workspace-update", space: "ops", kind: "decision" } as any); return { content: [{ type: "text" as const, text: `Decision recorded (${id})` }] }; }
      ),
      tool("getPendingDecisions", "Get all pending decisions.",
        {},
        async () => { const ws = await import("./johnny-workspace.js"); const decisions = await ws.getPendingDecisions(); return { content: [{ type: "text" as const, text: JSON.stringify(decisions, null, 2) }] }; }
      ),
      tool("resolveDecision", "Mark a pending decision as resolved.",
        { id: z.string(), resolution: z.string() },
        async (args) => { const ws = await import("./johnny-workspace.js"); await ws.resolveDecision(args); broadcast({ type: "johnny:workspace-update", space: "ops", kind: "decision" } as any); return { content: [{ type: "text" as const, text: "Decision resolved" }] }; }
      ),
      tool("addList", "Create a new checklist/list for the user.",
        { title: z.string(), items: z.array(z.string()) },
        async (args) => { const ws = await import("./johnny-workspace.js"); const id = await ws.addList(args); broadcast({ type: "johnny:workspace-update", space: "user", kind: "list" } as any); return { content: [{ type: "text" as const, text: `List "${args.title}" created (${id})` }] }; }
      ),
      tool("getLists", "Get all user lists.",
        {},
        async () => { const ws = await import("./johnny-workspace.js"); const lists = await ws.getLists(); return { content: [{ type: "text" as const, text: JSON.stringify(lists, null, 2) }] }; }
      ),
      tool("updateList", "Update items in a list.",
        { id: z.string(), items: z.array(z.object({ text: z.string(), done: z.boolean() })) },
        async (args) => { const ws = await import("./johnny-workspace.js"); await ws.updateList(args); broadcast({ type: "johnny:workspace-update", space: "user", kind: "list" } as any); return { content: [{ type: "text" as const, text: "List updated" }] }; }
      ),
      tool("deleteList", "Delete a list.",
        { id: z.string() },
        async (args) => { const ws = await import("./johnny-workspace.js"); await ws.deleteList(args); return { content: [{ type: "text" as const, text: "List deleted" }] }; }
      ),
      tool("getWorkspaceSummary", "Get a compact summary of Johnny's workspace (notes, reminders, decisions, lists).",
        {},
        async () => { const ws = await import("./johnny-workspace.js"); const summary = await ws.getWorkspaceSummary(); return { content: [{ type: "text" as const, text: summary }] }; }
      ),

      // ─── Agent Dispatch Tools ──────────────────────────────
      // These tools allow any consumer (superpowers, workflows, other agents)
      // to launch oficina agents and query their results programmatically.

      tool(
        "dispatchAgent",
        "Launch an oficina agent to work on a task. Returns immediately with session metadata — the agent runs in the background. Use getAgentResult to check status and retrieve output. Call this tool multiple times in parallel to dispatch several agents simultaneously for independent tasks.",
        {
          agentType: z.string().describe("The agent ID to dispatch (use getOfficeAgents to see available agents)"),
          prompt: z.string().describe("The complete, self-contained task description. Include all context the agent needs — do NOT reference external conversation state."),
        },
        async (args) => {
          const state = getState();
          if (!state) {
            return { content: [{ type: "text" as const, text: JSON.stringify({ error: "no_project_connected" }) }] };
          }

          // Validate agent exists
          const agent = state.agents.get(args.agentType);
          if (!agent) {
            const available = Array.from(state.agents.values()).map(a => ({ id: a.id, name: a.name, role: a.role.split("\n")[0].slice(0, 100) }));
            return {
              content: [{ type: "text" as const, text: JSON.stringify({
                error: "agent_not_found",
                message: `Agent "${args.agentType}" not found. Available agents:`,
                availableAgents: available,
              }, null, 2) }],
            };
          }

          const sessionId = launchAgent({
            agentType: args.agentType,
            prompt: args.prompt,
            projectPath: state.path,
          });

          return {
            content: [{ type: "text" as const, text: JSON.stringify({
              sessionId,
              agentType: args.agentType,
              agentName: agent.name,
              agentRole: agent.role.split("\n")[0].slice(0, 200),
              status: "starting",
            }, null, 2) }],
          };
        }
      ),

      tool(
        "getAgentResult",
        "Check the status and result of a dispatched agent session. Returns current status, and output/error when the agent has finished. Use this after dispatchAgent to poll for completion.",
        {
          sessionId: z.string().describe("The session ID returned by dispatchAgent"),
        },
        async (args) => {
          const session = getAgentSession(args.sessionId);
          if (!session) {
            return {
              content: [{ type: "text" as const, text: JSON.stringify({
                error: "session_not_found",
                message: `Session "${args.sessionId}" not found. It may have expired or the ID is incorrect.`,
              }, null, 2) }],
            };
          }

          const result: Record<string, unknown> = {
            sessionId: session.id,
            agentType: session.agentType,
            status: session.status,
            prompt: session.prompt.slice(0, 500),
          };

          // Prefer digest over raw text — structured and compact
          if (session.status === "done" && session.lastDigest) {
            const d = session.lastDigest;
            result.summary = d.summary;
            result.whatWasDone = d.whatWasDone;
            result.decisions = d.decisions;
            result.discoveries = d.discoveries;
            result.filesModified = d.filesModified;
            result.problems = d.problems;
          } else if (session.status === "done" && session.lastResultText) {
            // Fallback to raw text (truncated) if no digest available
            result.output = session.lastResultText.slice(0, 1500);
          }

          if (session.status === "error") {
            result.error = session.lastResultText || "Agent failed with unknown error";
          }

          if (session.status === "done" || session.status === "error") {
            result.durationMs = Date.now() - session.startedAt;
          }

          return {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          };
        }
      ),
      // ─── Workspace Tools (agents save/read their own workspace, CLI reads any) ─────

      tool(
        "saveWorkspaceArtifact",
        `Save an artifact to your workspace. Use this at the END of every task to persist your findings, reports, or results.
Your workspace is at .claude/oficina/workspaces/{your-agent-id}/ with sections visible in the UI.
OBLIGATORIO: Always save at least one report to "reports" when finishing a task.`,
        {
          section: z.string().describe("Section ID from your workspace (e.g., 'reports', 'artifacts', 'patterns', 'notes', 'incidents', 'flows')"),
          title: z.string().describe("Descriptive title (e.g., 'Análisis del flujo de login')"),
          type: z.string().describe("Artifact type: report, flow, incident, reference, note, pattern, artifact"),
          content: z.string().describe("Full markdown content of the artifact"),
        },
        async (args, { meta }: any) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };

          // Resolve agent type from the calling session
          const { saveArtifact, initWorkspace } = await import("./workspace-manager.js");
          const sessions = getAgentSessions();
          const callingSession = sessions.find(s => s.status === "processing" || s.status === "starting");
          const agentType = callingSession?.agentType || "unknown";

          await initWorkspace(state.path, agentType);
          const fileName = await saveArtifact(state.path, agentType, args.section, args.title, args.type, args.content);
          broadcast({ type: "workspace:artifact-saved", agentType, section: args.section, fileName } as any);
          return { content: [{ type: "text" as const, text: `Guardado en ${agentType}/${args.section}/${fileName}` }] };
        }
      ),

      tool(
        "listWorkspaceArtifacts",
        "List artifacts in a workspace section. Without agentType, lists YOUR workspace. With agentType, lists another agent's workspace (useful for CLI/Johnny to review agent work).",
        {
          agentType: z.string().optional().describe("Agent ID to query (e.g., 'flow-analyzer'). Omit to list your own."),
          section: z.string().optional().describe("Section ID (e.g., 'reports'). Omit to list all sections with counts."),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };

          const { readWorkspaceMeta, listSectionFiles, getWorkspaceStats } = await import("./workspace-manager.js");
          // Resolve agent type
          let agentType = args.agentType;
          if (!agentType) {
            const sessions = getAgentSessions();
            const callingSession = sessions.find(s => s.status === "processing" || s.status === "starting");
            agentType = callingSession?.agentType || "unknown";
          }

          if (!args.section) {
            // Return overview: sections + artifact counts
            const stats = await getWorkspaceStats(state.path, agentType);
            const meta = await readWorkspaceMeta(state.path, agentType);
            const sections = meta?.sections.map(s => ({
              id: s.id,
              label: s.label,
              count: stats[s.id] || 0,
              trigger: s.trigger,
            })) || [];
            return { content: [{ type: "text" as const, text: JSON.stringify(sections, null, 2) }] };
          }

          const files = await listSectionFiles(state.path, agentType, args.section);
          return { content: [{ type: "text" as const, text: JSON.stringify(files.map(f => ({ fileName: f.fileName, title: f.title, type: f.type, date: f.date })), null, 2) }] };
        }
      ),

      tool(
        "readWorkspaceArtifact",
        "Read the full content of a workspace artifact. Use to review reports, patterns, or any saved work from any agent.",
        {
          agentType: z.string().describe("Agent ID (e.g., 'flow-analyzer', 'test-runner')"),
          section: z.string().describe("Section ID (e.g., 'reports')"),
          fileName: z.string().describe("Artifact filename (e.g., '2026-03-30-test-results.md')"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };

          const { readArtifact } = await import("./workspace-manager.js");
          const artifact = await readArtifact(state.path, args.agentType, args.section, args.fileName);
          if (!artifact) return { content: [{ type: "text" as const, text: `Artefacto no encontrado: ${args.agentType}/${args.section}/${args.fileName}` }] };
          return { content: [{ type: "text" as const, text: `# ${artifact.title}\n**Tipo:** ${artifact.type} | **Fecha:** ${artifact.date} | **Agente:** ${artifact.agent}\n\n${artifact.content}` }] };
        }
      ),

      tool(
        "searchWorkspaceKnowledge",
        "Search past session digests across all agents. Returns a compact index of matching sessions. Use this BEFORE investigating the project to check if a previous agent already discovered what you need.",
        {
          query: z.string().describe("Search keywords (e.g., 'email validation', 'auth module', 'RegisterForm')"),
          agentType: z.string().optional().describe("Filter by agent type. Omit to search across all agents."),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };

          const results = await searchDigests(state.path, args.query, args.agentType);
          if (results.length === 0) {
            return { content: [{ type: "text" as const, text: JSON.stringify({ results: [], message: "No matching sessions found." }) }] };
          }

          const compact = results.slice(0, 10).map((r) => ({
            agentType: r.agentType,
            date: r.timestamp.split("T")[0],
            summary: r.summary,
            files: r.filesModified,
            concepts: r.concepts,
            fileName: r.fileName,
          }));

          return { content: [{ type: "text" as const, text: JSON.stringify({ results: compact, total: results.length }, null, 2) }] };
        }
      ),

      tool(
        "readSessionDigest",
        "Read the full content of a session digest. Use after searchWorkspaceKnowledge to get detailed information about a specific past session.",
        {
          agentType: z.string().describe("Agent type that created the digest"),
          fileName: z.string().describe("Digest filename from searchWorkspaceKnowledge results"),
        },
        async (args) => {
          const state = getState();
          if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };

          const content = await readDigest(state.path, args.agentType, args.fileName);
          if (!content) {
            return { content: [{ type: "text" as const, text: `Digest not found: ${args.agentType}/sessions/${args.fileName}` }] };
          }

          return { content: [{ type: "text" as const, text: content }] };
        }
      ),
    ],
  });
}
