import { query, forkSession } from "@anthropic-ai/claude-agent-sdk";
import { broadcast } from "./ws.js";
import { getState, updateAgentState } from "./state.js";
import { recordAgentEvent, initAgentSession, updateSessionStatus as updateStoreStatus } from "./session-store.js";
import { getPersonality } from "@oficina/shared";
import { updateAgentStatus, recordAgentRun } from "./office-config.js";
import {
  initSessionPermissions,
  cleanupSessionPermissions,
} from "./permissions.js";
import { createOfficeMcpServer } from "./mcp-tools.js";
import { readFile } from "fs/promises";
import { readFileSync } from "fs";
import { join, dirname, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const oficinaRoot = resolve(__dirname, "..", "..");
import { initMemory, listMemoryFiles, readAgentMemory, addPendingLearning } from "./engine/index.js";
import { buildMemoryBlock } from "./engine/memory-injector.js";
import { extractLearnings } from "./engine/learning-extractor.js";
import { buildDigestPrompt, parseDigestResponse, saveDigest, formatDigestForNotification, loadDigestIndex, type SessionDigest } from "./engine/session-digest.js";
import { initWorkspace, readWorkspaceMeta, saveArtifact, listSectionFiles } from "./workspace-manager.js";
import { processForVoice, getVoiceConfig, isVoiceEnabledForChat } from "./voice-manager.js";
import { writeEntry } from "./activity-log.js";
// Dynamic import to avoid circular dependency (cli.ts imports agent-process.ts)
async function getCliModule() {
  return import("./cli.js");
}

// ─── Output formatting wrapper ──────────────────────────
// Appended to agent system prompts so output renders well in the RPG chat UI.
// Compact output rules — appended to every agent's system prompt.
const OUTPUT_FORMAT_WRAPPER = `
# Rules
Español, conciso, markdown tables. context7 para docs. Git: solo add/stage, NO commit.
Al finalizar: guarda reporte con saveWorkspaceArtifact (tu pestaña se cierra automáticamente).
Eficiencia: sin openers/closers/filler, código primero, fragmentos OK, tablas sobre prosa.

# Output (OBLIGATORIO al final)
\`\`\`sprite
Frase en personaje, max 60 chars
\`\`\`
\`\`\`voice
Resumen hablado natural, sin código
\`\`\`
`;


interface AgentSession {
  id: string;
  agentType: string;
  abortController: AbortController;
  sessionId: string | null;
  status: "starting" | "processing" | "waiting_input" | "done" | "error" | "archived";
  prompt: string;
  projectPath: string;
  startedAt: number;
  queryRef: any | null;
  cachedModels: any[];
  /** Collected conversation messages for learning extraction */
  messages: Array<{ role: string; content: string }>;
  /** Optional structured output format for workflow steps */
  outputFormat?: { type: "json_schema"; schema: Record<string, unknown>; name?: string; description?: string };
}

const agents = new Map<string, AgentSession>();

/** Check if any other session of the same agent type is still active */
export function hasActiveSibling(agentType: string, excludeId: string): boolean {
  for (const [id, s] of agents) {
    if (id === excludeId) continue;
    if (s.agentType === agentType && (s.status === "starting" || s.status === "processing")) {
      return true;
    }
  }
  return false;
}

/** Check if any session of the given agent type is currently active */
export function hasActiveSession(agentType: string): boolean {
  for (const s of agents.values()) {
    if (s.agentType === agentType && (s.status === "starting" || s.status === "processing")) {
      return true;
    }
  }
  return false;
}

/** Compute the aggregate visual state for an agent type across all its sessions */
function computeAggregateState(agentType: string): "working" | "done" | "failed" | "idle" {
  let hasWorking = false;
  let hasFailed = false;
  let hasDone = false;

  for (const s of agents.values()) {
    if (s.agentType !== agentType) continue;
    if (s.status === "starting" || s.status === "processing") hasWorking = true;
    else if (s.status === "error") hasFailed = true;
    else if (s.status === "done") hasDone = true;
  }

  if (hasWorking) return "working";
  if (hasFailed) return "failed";
  if (hasDone) return "done";
  return "idle";
}

export function launchAgent(opts: {
  agentType: string;
  prompt: string;
  projectPath: string;
  outputFormat?: { type: "json_schema"; schema: Record<string, unknown>; name?: string; description?: string };
}): string {
  const id = `${opts.agentType}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const abortController = new AbortController();

  initSessionPermissions(id);

  const session: AgentSession = {
    id,
    agentType: opts.agentType,
    abortController,
    sessionId: null,
    status: "starting",
    prompt: opts.prompt,
    projectPath: opts.projectPath,
    startedAt: Date.now(),
    queryRef: null,
    cachedModels: [],
    messages: [],
    outputFormat: opts.outputFormat,
  };
  (session as any).originalPrompt = opts.prompt;
  (session as any).lastToolCall = "";
  agents.set(id, session);
  initAgentSession(id, opts.agentType, opts.prompt);

  console.log(`[agent:${id}] Launching via SDK`);

  updateAgentState(opts.agentType, "working");
  broadcast({ type: "agent:state-change", agentId: opts.agentType, state: "working" });
  updateAgentStatus(opts.projectPath, opts.agentType, {
    state: "working",
    lastPrompt: opts.prompt,
    totalRuns: undefined as any,
  }).catch(() => {});

  broadcastAgent(id, {
    type: "agent-tab:launched",
    agentId: id,
    agentType: opts.agentType,
    prompt: opts.prompt,
  });

  // Run SDK query in background (non-blocking)
  runAgentQuery(id, opts.prompt).catch((err) => {
    console.error(`[agent:${id}] Fatal error:`, err);
    handleAgentExit(id, 1);
  });

  return id;
}

// ─── Built-in Agent MCP Resolution ──────────────────────

function getBuiltInProjectConfig(): Record<string, any> {
  try {
    const homedir = process.env.HOME || process.env.USERPROFILE || "";
    const claudeJsonPath = join(homedir, ".claude.json");
    const raw = readFileSync(claudeJsonPath, "utf-8");
    const config = JSON.parse(raw);
    const projects = config.projects || {};

    // First try: resolve from __dirname (works in dev mode)
    const oficinaPath = resolve(__dirname, "..", "..");
    if (projects[oficinaPath]) return projects[oficinaPath];

    // Second try: use the currently connected project path from state
    const state = getState();
    if (state?.path && projects[state.path]) return projects[state.path];

    return {};
  } catch {
    return {};
  }
}

async function getBuiltInMcpServers(): Promise<Record<string, any>> {
  const servers: Record<string, any> = {};
  const homedir = process.env.HOME || process.env.USERPROFILE || "";

  // 1. Load global MCP servers from ~/.claude.json (top-level, not under projects)
  try {
    const raw = readFileSync(join(homedir, ".claude.json"), "utf-8");
    const globalConfig = JSON.parse(raw);
    if (globalConfig.mcpServers) {
      Object.assign(servers, globalConfig.mcpServers);
    }
  } catch { /* no global config */ }

  // 2. Load global MCP servers from ~/.claude/settings.json
  try {
    const raw = readFileSync(join(homedir, ".claude", "settings.json"), "utf-8");
    const settings = JSON.parse(raw);
    if (settings.mcpServers) {
      Object.assign(servers, settings.mcpServers);
    }
  } catch { /* no settings file */ }

  // 3. Load project-specific MCP servers (project config overrides global)
  const projectConfig = getBuiltInProjectConfig();
  if (projectConfig.mcpServers) {
    Object.assign(servers, projectConfig.mcpServers);
  }

  // Ensure Asana MCP is available if we have a token
  const asanaToken = resolveAsanaToken();
  if (asanaToken && !servers.asana) {
    servers.asana = {
      command: "npx",
      args: ["-y", "@roychri/mcp-server-asana@beta"],
      env: { ASANA_ACCESS_TOKEN: asanaToken },
    };
  } else if (asanaToken && servers.asana) {
    // Ensure the token is set even if the config exists
    servers.asana.env = { ...servers.asana.env, ASANA_ACCESS_TOKEN: asanaToken };
  }

  return servers;
}

/** Resolve the Asana user identity from the configured personal access token */
export async function resolveAsanaUser(): Promise<{ gid: string; name: string } | null> {
  try {
    const token = resolveAsanaToken();
    if (!token) return null;
    const res = await fetch("https://app.asana.com/api/1.0/users/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json() as { data: { gid: string; name: string } };
    return { gid: data.data.gid, name: data.data.name };
  } catch {
    return null;
  }
}

/** Resolve the Asana API token from the configured MCP server */
export function resolveAsanaToken(): string | null {
  // Priority: env var > global config > project config > scan all projects
  if (process.env.ASANA_ACCESS_TOKEN) return process.env.ASANA_ACCESS_TOKEN;

  const homedir = process.env.HOME || process.env.USERPROFILE || "";

  // Check global ~/.claude.json top-level mcpServers
  try {
    const raw = readFileSync(join(homedir, ".claude.json"), "utf-8");
    const globalConfig = JSON.parse(raw);
    const globalToken = globalConfig.mcpServers?.asana?.env?.ASANA_ACCESS_TOKEN;
    if (globalToken) return globalToken;
  } catch { /* ignore */ }

  // Check ~/.claude/settings.json
  try {
    const raw = readFileSync(join(homedir, ".claude", "settings.json"), "utf-8");
    const settings = JSON.parse(raw);
    const settingsToken = settings.mcpServers?.asana?.env?.ASANA_ACCESS_TOKEN;
    if (settingsToken) return settingsToken;
  } catch { /* ignore */ }

  // Check project-specific config
  const config = getBuiltInProjectConfig();
  const fromConfig = config.mcpServers?.asana?.env?.ASANA_ACCESS_TOKEN;
  if (fromConfig) return fromConfig;

  // Last resort: scan all projects in ~/.claude.json
  try {
    const raw = readFileSync(join(homedir, ".claude.json"), "utf-8");
    const allProjects = JSON.parse(raw).projects || {};
    for (const proj of Object.values(allProjects) as any[]) {
      const token = proj?.mcpServers?.asana?.env?.ASANA_ACCESS_TOKEN;
      if (token) return token;
    }
  } catch { /* ignore */ }

  return null;
}

// ─── SDK Query Runners ───────────────────────────────────

async function runAgentQuery(agentId: string, prompt: string): Promise<void> {
  const session = agents.get(agentId)!;
  const officeMcp = createOfficeMcpServer();

  // Build memory block for this agent
  const state = getState();
  let memoryAppend = "";
  if (state) {
    await initMemory(state.path);

    // Sync custom workspace sections from agent .md (if defined)
    try {
      const agentMdPath = join(state.path, ".claude", "agents", `${session.agentType}.md`);
      const agentMdContent = await readFile(agentMdPath, "utf-8");
      const { syncWorkspaceFromAgent } = await import("./workspace-manager.js");
      await syncWorkspaceFromAgent(state.path, session.agentType, agentMdContent);
    } catch { /* agent .md may not exist (built-in agents) */ }

    const globalFiles = await listMemoryFiles(state.path);
    const agentMem = await readAgentMemory(state.path, session.agentType);
    const globalOnly = globalFiles.filter((f) => f.category !== "agent");
    const wsMeta = await readWorkspaceMeta(state.path, session.agentType);
    const recentDigests = await loadDigestIndex(state.path, session.agentType);
    memoryAppend = buildMemoryBlock(globalOnly, agentMem, wsMeta?.sections, undefined, recentDigests);
  }

  // Build personality block for this agent's identity
  const personality = getPersonality(session.agentType, session.agentType, '');

  // Team roster — lightweight reference instead of full list (saves ~500 tokens)
  const teamRoster = "\n\nEres parte de un equipo de agentes especializados. Usa la herramienta MCP `getOfficeAgents` si necesitas ver quién está disponible. Si una subtarea no es tu especialidad, sugiere al usuario qué agente puede ayudar.";

  // Determine if this is a built-in agent (e.g. asana-pm) before building prompt
  const isBuiltIn = state?.agents.get(session.agentType)?.builtIn === true;

  // For built-in agents, resolve user identity and inject workspace context
  let builtInContext = "";
  if (isBuiltIn) {
    const asanaUser = await resolveAsanaUser();
    const userLine = asanaUser
      ? `- Usuario: "${asanaUser.name}" (GID: ${asanaUser.gid})
- Para filtrar SUS tareas: busca en la respuesta JSON donde assignee.gid == "${asanaUser.gid}"`
      : `- No se pudo resolver la identidad del usuario en Asana. Pide al usuario su nombre de Asana.`;
    builtInContext = `\n\n## Contexto del Workspace
- Workspace: "Fiado" (GID: 1203427384248515)
${userLine}
- La respuesta de asana_search_tasks puede incluir tareas de TODO el workspace. SIEMPRE filtra por assignee.gid para mostrar solo las del usuario.
- Para conocer las secciones de un proyecto, usa asana_get_project_sections con el project GID. NUNCA asumas nombres de secciones — consúltalos siempre.`;
  }

  // Compact MCP tool hints per agent type — only list what they need
  const mcpHint = isBuiltIn && session.agentType === "project-architect"
    ? `MCP tools: getOfficeAgents, getProjectInfo, getProjectMemory, readAgent, createAgent, updateAgent, reportActivity, proposeMemory, addNote, getNotes, dispatchAgent, getAgentResult. También: Read, Grep, Glob, Edit, Write, Bash.`
    : isBuiltIn
    ? `MCP tools (DEBES usar al terminar): setAsanaData, reportActivity, getActivityDigest, addNote, getNotes, deleteNote, addReminder, getReminders, resolveReminder, addPendingDecision, resolveDecision, getWorkspaceSummary.`
    : `Oficina MCP: saveWorkspaceArtifact, searchWorkspaceKnowledge. Usa searchWorkspaceKnowledge para consultar trabajo previo antes de investigar.`;

  const PERSONALITY_BLOCK = `# ${personality.displayName} — ${personality.title}
${personality.voicePrompt}
${teamRoster}
${mcpHint}${builtInContext}
`;

  const systemAppend = PERSONALITY_BLOCK + (memoryAppend ? `${memoryAppend}\n\n${OUTPUT_FORMAT_WRAPPER}` : OUTPUT_FORMAT_WRAPPER);

  // For built-in agents, load MCP servers from oficina-pixelart's .claude.json
  const builtInMcps = isBuiltIn ? await getBuiltInMcpServers() : {};
  const mcpServers: Record<string, any> = { "oficina-pixelart": officeMcp, ...builtInMcps };

  const q = query({
    prompt,
    options: {
      cwd: session.projectPath,
      additionalDirectories: [oficinaRoot],
      agent: session.agentType,
      abortController: session.abortController,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      settingSources: ["user", "project"],
      systemPrompt: {
        type: "preset" as const,
        preset: "claude_code" as const,
        append: systemAppend,
      },
      maxTurns: 50,
      maxBudgetUsd: 5.0,
      includePartialMessages: true,
      enableFileCheckpointing: true,
      promptSuggestions: true,
      fallbackModel: "claude-sonnet-4-6",
      thinking: { type: "adaptive" as const },
      mcpServers,
      // Built-in agents that are MCP-only (no filesystem/shell access)
      // project-architect needs filesystem access to validate project conventions
      ...(isBuiltIn && session.agentType !== "project-architect" && {
        disallowedTools: ["Read", "Write", "Edit", "Bash", "Grep", "Glob", "WebSearch", "WebFetch", "Agent"],
      }),

      // ─── SDK Features ────────────────────────────────
      // Hooks: intercept tool use, broadcast to agent tab
      hooks: {
        PreToolUse: [{
          hooks: [async (input: any) => {
            broadcastAgent(agentId, {
              type: "agent-tab:hook_pre_tool",
              agentId,
              toolName: input.tool_name,
              toolInput: JSON.stringify(input.tool_input || {}).slice(0, 500),
            });
            (agents.get(agentId) as any).lastToolCall = input.tool_name;
            return { continue: true };
          }],
        }],
        PostToolUse: [{
          hooks: [async (input: any) => {
            broadcastAgent(agentId, {
              type: "agent-tab:hook_post_tool",
              agentId,
              toolName: input.tool_name,
              output: (input.tool_output || "").slice(0, 300),
            });
            return {};
          }],
        }],
      },
      // Elicitation: forward MCP input requests to the UI
      onElicitation: async (request: any) => {
        broadcastAgent(agentId, {
          type: "agent-tab:elicitation",
          agentId,
          mode: request.mode,
          message: request.message,
          schema: request.schema,
        });
        return { action: "accept" as const };
      },
      // Agent progress summaries: periodic AI descriptions
      agentProgressSummaries: true,
      // Structured output format for workflow steps
      ...(session.outputFormat ? { outputFormat: session.outputFormat } : {}),
    },
  });
  session.queryRef = q;

  try {
    for await (const msg of q) {
      // Check if agent was stopped mid-stream
      if (session.abortController.signal.aborted) {
        console.log(`[agent:${agentId}] Abort detected, breaking out of query loop`);
        break;
      }
      handleSDKMessage(agentId, msg);
    }
    if (!session.abortController.signal.aborted) {
      handleAgentExit(agentId, 0);
    }
  } catch (err: any) {
    const wasAborted = err?.name === "AbortError" || session.abortController.signal.aborted;
    writeEntry({
      actor: "server",
      type: wasAborted ? "agent-cancelled" : "agent-error",
      summary: `${session.agentType} ${wasAborted ? "fue cancelado" : "falló"}: ${(err as any)?.message || "unknown error"}`,
      status: wasAborted ? "cancelled" : "error",
      originalPrompt: ((session as any).originalPrompt || "").slice(0, 500),
      lastAction: (session as any).lastToolCall || undefined,
    }).then(written => {
      broadcast({ type: "activity:new-entry", entry: written } as any);
    }).catch(() => {}); // Don't fail the main flow

    // AbortError is expected when user stops the agent
    if (wasAborted) {
      console.log(`[agent:${agentId}] Aborted by user`);
    } else {
      console.error(`[agent:${agentId}] Query error:`, err);
      handleAgentExit(agentId, 1);
    }
  }
}

async function runResumedQuery(agentId: string, text: string): Promise<void> {
  const session = agents.get(agentId)!;

  const q = query({
    prompt: text,
    options: {
      cwd: session.projectPath,
      additionalDirectories: [oficinaRoot],
      resume: session.sessionId!,
      abortController: session.abortController,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      settingSources: ["user", "project"],
      maxTurns: 50,
      maxBudgetUsd: 5.0,
      includePartialMessages: true,
      enableFileCheckpointing: true,
      promptSuggestions: true,
      fallbackModel: "claude-sonnet-4-6",
      thinking: { type: "adaptive" as const },
    },
  });
  session.queryRef = q;

  try {
    for await (const msg of q) {
      if (session.abortController.signal.aborted) {
        console.log(`[agent:${agentId}] Abort detected in resume, breaking`);
        break;
      }
      handleSDKMessage(agentId, msg);
    }
    if (!session.abortController.signal.aborted) {
      handleAgentExit(agentId, 0);
    }
  } catch (err: any) {
    if (err?.name === "AbortError" || session.abortController.signal.aborted) {
      console.log(`[agent:${agentId}] Resume aborted by user`);
    } else {
      console.error(`[agent:${agentId}] Resume query error:`, err);
      handleAgentExit(agentId, 1);
    }
  }
}

// ─── Public API ──────────────────────────────────────────

export function sendToAgent(agentId: string, text: string): boolean {
  const session = agents.get(agentId);
  if (!session?.sessionId) return false;

  // Cancel auto-close timer if user decides to continue chatting
  if ((session as any).autoCloseTimer) {
    clearTimeout((session as any).autoCloseTimer);
    (session as any).autoCloseTimer = null;
  }

  // Fresh abort controller for this follow-up
  session.abortController = new AbortController();
  session.status = "processing";

  updateAgentState(session.agentType, "working");
  broadcast({ type: "agent:state-change", agentId: session.agentType, state: "working" });

  broadcastAgent(agentId, {
    type: "agent-tab:user_message",
    agentId,
    text,
  });

  console.log(`[agent:${agentId}] Follow-up: "${text.slice(0, 60)}"`);

  runResumedQuery(agentId, text).catch((err) => {
    console.error(`[agent:${agentId}] Resume error:`, err);
    handleAgentExit(agentId, 1);
  });

  return true;
}

/**
 * Save a fallback report if the agent didn't save one during its run.
 * Checks the "reports" section — if empty, creates one from lastResultText.
 */
async function saveAutoReport(session: AgentSession & { lastResultText?: string }): Promise<void> {
  try {
    // If we have a digest, it already serves as the report
    if ((session as any).lastDigest) return;

    const existing = await listSectionFiles(session.projectPath, session.agentType, "reports");
    // Only save if no reports exist from this session (check last 5 min)
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const recentReport = existing.find(r => r.date > fiveMinAgo);
    if (recentReport) return; // Agent already saved a report

    const resultText = session.lastResultText || "";
    if (!resultText) return; // Nothing to save

    const content = `## Reporte Auto-generado\n\n**Prompt original:** ${((session as any).originalPrompt || "").slice(0, 500)}\n\n**Resultado:**\n\n${resultText.slice(0, 3000)}`;
    await saveArtifact(
      session.projectPath,
      session.agentType,
      "reports",
      `auto-report-${session.agentType}`,
      "auto-report",
      content,
      { session: (session as any).id || "unknown" },
    );
    console.log(`[agent:${session.agentType}] Auto-report saved (agent didn't save one)`);
  } catch (err) {
    console.error(`[agent:${session.agentType}] Failed to save auto-report:`, err);
  }
}

/** Archive an agent: kill the process but keep the tab visible with results */
export async function archiveAgent(agentId: string): Promise<boolean> {
  const session = agents.get(agentId);
  if (!session) return false;

  // Cancel auto-close timer
  if ((session as any).autoCloseTimer) {
    clearTimeout((session as any).autoCloseTimer);
    (session as any).autoCloseTimer = null;
  }

  // Save fallback report before killing the process
  await saveAutoReport(session as any);

  // Abort the SDK session
  session.abortController.abort();
  if (session.queryRef && typeof (session.queryRef as any).abort === "function") {
    try { (session.queryRef as any).abort(); } catch { /* ignore */ }
  }
  session.status = "archived";

  cleanupSessionPermissions(agentId);

  const aggregated = computeAggregateState(session.agentType);
  const visualState = aggregated === "done" || aggregated === "failed" ? "idle" : aggregated;
  updateAgentState(session.agentType, visualState);
  broadcast({ type: "agent:state-change", agentId: session.agentType, state: visualState });

  broadcastAgent(agentId, {
    type: "agent-tab:archived",
    agentId,
  });

  // Notify CLI — compact, no result text
  notifyCliAgentDone(session.agentType, "archivado");

  console.log(`[agent:${agentId}] Archived (process killed, tab preserved)`);
  return true;
}

export async function stopAgent(agentId: string): Promise<boolean> {
  const session = agents.get(agentId);
  if (!session) return false;

  // Cancel auto-close timer
  if ((session as any).autoCloseTimer) {
    clearTimeout((session as any).autoCloseTimer);
    (session as any).autoCloseTimer = null;
  }

  // Save fallback report before killing the process
  await saveAutoReport(session as any);

  const entry = {
    actor: "server" as const,
    type: "agent-cancelled" as const,
    summary: `${session.agentType} detenido manualmente`,
    status: "cancelled" as const,
    originalPrompt: ((session as any).originalPrompt || "").slice(0, 500),
  };
  writeEntry(entry).then(written => {
    broadcast({ type: "activity:new-entry", entry: written } as any);
  }).catch(() => {});

  // Abort via both the AbortController AND the query ref's abort method
  session.abortController.abort();
  if (session.queryRef && typeof (session.queryRef as any).abort === "function") {
    try { (session.queryRef as any).abort(); } catch { /* ignore */ }
  }
  session.status = "done";

  cleanupSessionPermissions(agentId);

  const aggregated = computeAggregateState(session.agentType);
  const visualState = aggregated === "done" || aggregated === "failed" ? "idle" : aggregated;
  updateAgentState(session.agentType, visualState);
  broadcast({ type: "agent:state-change", agentId: session.agentType, state: visualState });

  // Close the tab — user explicitly stopped, no need to keep it
  broadcastAgent(agentId, {
    type: "agent-tab:auto_closed",
    agentId,
  });

  // Notify CLI — compact, no result text
  notifyCliAgentDone(session.agentType, "detenido");

  console.log(`[agent:${agentId}] Stopped + tab closed`);
  return true;
}

/** Complete an agent: same as auto-close timeout but triggered immediately by user */
export async function completeAgent(agentId: string): Promise<boolean> {
  const session = agents.get(agentId);
  if (!session) return false;

  // Cancel auto-close timer (user is completing manually)
  if ((session as any).autoCloseTimer) {
    clearTimeout((session as any).autoCloseTimer);
    (session as any).autoCloseTimer = null;
  }

  // Save fallback report before killing the process
  await saveAutoReport(session as any);

  // Abort the SDK session
  session.abortController.abort();
  if (session.queryRef && typeof (session.queryRef as any).abort === "function") {
    try { (session.queryRef as any).abort(); } catch { /* ignore */ }
  }
  session.status = "done";

  cleanupSessionPermissions(agentId);

  const aggregated = computeAggregateState(session.agentType);
  const visualState = aggregated === "done" || aggregated === "failed" ? "idle" : aggregated;
  updateAgentState(session.agentType, visualState);
  broadcast({ type: "agent:state-change", agentId: session.agentType, state: visualState });

  broadcastAgent(agentId, {
    type: "agent-tab:auto_closed",
    agentId,
  });

  // Notify CLI — completed by user action
  notifyCliAgentDone(session.agentType, "completado");

  console.log(`[agent:${agentId}] Completed by user (manual finalize)`);
  return true;
}

export function getAgentSessions(): Array<{
  id: string;
  agentType: string;
  status: string;
  prompt: string;
  startedAt: number;
}> {
  return Array.from(agents.values()).map((s) => ({
    id: s.id,
    agentType: s.agentType,
    status: s.status,
    prompt: s.prompt,
    startedAt: s.startedAt,
  }));
}

export function getAgentSession(agentId: string) {
  const s = agents.get(agentId);
  if (!s) return null;
  return {
    id: s.id, agentType: s.agentType, status: s.status, prompt: s.prompt, startedAt: s.startedAt,
    lastResultText: (s as any).lastResultText, lastResult: (s as any).lastResultText,
    lastDigest: (s as any).lastDigest as SessionDigest | undefined,
  };
}

export async function rewindAgent(agentId: string, userMessageId: string, dryRun = false): Promise<any> {
  const session = agents.get(agentId);
  if (!session?.queryRef) return null;
  try {
    return await session.queryRef.rewindFiles(userMessageId, { dryRun });
  } catch (e) {
    console.error(`[agent:${agentId}] Rewind error:`, e);
    return null;
  }
}

export async function forkAgentSession(agentId: string): Promise<{ sessionId: string } | null> {
  const session = agents.get(agentId);
  if (!session?.sessionId) return null;
  try {
    const result = await forkSession(session.sessionId, { dir: session.projectPath });
    console.log(`[agent:${agentId}] Forked session → ${result.sessionId}`);
    return { sessionId: result.sessionId };
  } catch (e) {
    console.error(`[agent:${agentId}] Fork error:`, e);
    return null;
  }
}

export async function stopAgentTask(agentId: string, taskId: string): Promise<boolean> {
  const session = agents.get(agentId);
  if (!session?.queryRef) return false;
  try {
    await session.queryRef.stopTask(taskId);
    return true;
  } catch (e) {
    console.error(`[agent:${agentId}] StopTask error:`, e);
    return false;
  }
}

export function setAgentModel(agentId: string, model: string): boolean {
  const session = agents.get(agentId);
  if (!session?.queryRef) return false;
  session.queryRef.setModel(model);
  broadcastAgent(agentId, { type: "agent-tab:model_changed", agentId, model });
  return true;
}

export async function getAvailableModels(agentId: string): Promise<any[]> {
  const session = agents.get(agentId);
  if (!session) return [];
  // Return cached models first (always available), try live query if possible
  if (session.cachedModels.length > 0) return session.cachedModels;
  if (!session.queryRef) return [];
  try {
    const models = await session.queryRef.supportedModels() || [];
    session.cachedModels = models;
    return models;
  } catch { return []; }
}

export async function getAvailableAgents(agentId: string): Promise<any[]> {
  const session = agents.get(agentId);
  if (!session?.queryRef) return [];
  try {
    return await session.queryRef.supportedAgents() || [];
  } catch { return []; }
}

// ─── Path Helper ────────────────────────────────────────

/** Convert absolute file paths to project-relative paths */
function toRelativePath(filePath: string | undefined, projectPath: string): string | undefined {
  if (!filePath) return undefined;
  if (filePath.startsWith(projectPath + "/")) {
    return filePath.slice(projectPath.length + 1);
  }
  if (filePath.startsWith(projectPath)) {
    return filePath.slice(projectPath.length);
  }
  return filePath;
}

// ─── Tool Sprite Phrases ────────────────────────────────

/**
 * Generate a contextual sprite phrase based on what tool the agent is using.
 * These are more descriptive than just "Leyendo..." — they describe WHY.
 */
function toolSpritePhrase(toolName: string, filePath: string | undefined, input: Record<string, unknown>): string | null {
  const short = filePath?.split("/").pop() || "";
  const dir = filePath?.split("/").slice(-2, -1)[0] || "";

  switch (toolName) {
    case "Read": {
      if (!short) return null;
      // Contextual based on file type/location
      if (short.endsWith(".json") && short.includes("package")) return "Revisando dependencias del proyecto...";
      if (short.endsWith(".json") && short.includes("config")) return "Analizando configuracion...";
      if (short.endsWith(".md") && dir === "agents") return "Estudiando un compañero del equipo...";
      if (short.endsWith(".md")) return `Leyendo documentacion: ${short}`;
      if (short.includes("test")) return `Analizando tests en ${short}`;
      if (short.endsWith(".env")) return "Revisando variables de entorno...";
      return `Investigando ${short}`;
    }
    case "Write": {
      if (!short) return "Creando archivo nuevo...";
      if (short.includes("test")) return `Escribiendo test: ${short}`;
      if (short.endsWith(".md")) return `Documentando: ${short}`;
      return `Construyendo ${short}`;
    }
    case "Edit": {
      if (!short) return "Aplicando cambios...";
      if (short.includes("test")) return `Ajustando test: ${short}`;
      return `Modificando ${short}`;
    }
    case "Bash": {
      const cmd = ((input.command as string) || "");
      if (cmd.includes("test") || cmd.includes("jest") || cmd.includes("vitest") || cmd.includes("pytest")) return "Ejecutando suite de tests...";
      if (cmd.includes("build") || cmd.includes("tsc") || cmd.includes("compile")) return "Verificando que compila...";
      if (cmd.includes("git add")) return "Preparando cambios para revision...";
      if (cmd.includes("git status")) return "Verificando estado del repo...";
      if (cmd.includes("git diff")) return "Revisando diferencias...";
      if (cmd.includes("npm install") || cmd.includes("pip install") || cmd.includes("cargo add")) return "Instalando dependencias...";
      if (cmd.includes("lint") || cmd.includes("eslint")) return "Verificando calidad del codigo...";
      return "Ejecutando comando...";
    }
    case "Glob":
      return "Mapeando estructura del proyecto...";
    case "Grep": {
      const pattern = (input.pattern as string) || "";
      if (pattern) return `Rastreando "${pattern.slice(0, 25)}" en el codigo`;
      return "Buscando patrones en el codigo...";
    }
    case "Agent":
      return "Pidiendo ayuda a un compañero...";
    default:
      return null;
  }
}

// ─── Tool Summary Helper ─────────────────────────────────

function summarizeTool(toolName: string, input: Record<string, unknown>): string {
  switch (toolName) {
    case "Read":
      return (input.file_path as string)?.split("/").slice(-2).join("/") || "";
    case "Write":
      return (input.file_path as string)?.split("/").slice(-2).join("/") || "";
    case "Edit":
      return (input.file_path as string)?.split("/").slice(-2).join("/") || "";
    case "Bash":
      return ((input.command as string) || "").slice(0, 80);
    case "Glob":
      return (input.pattern as string) || "";
    case "Grep":
      return `${input.pattern || ""} ${(input.path as string)?.split("/").slice(-2).join("/") || ""}`.trim();
    default:
      return "";
  }
}

// ─── Internal: SDK Message Handling ──────────────────────

function handleSDKMessage(agentId: string, msg: any): void {
  const session = agents.get(agentId);
  if (!session) return;

  if (msg.type === "system") {
    if (msg.subtype === "init") {
      session.sessionId = msg.session_id;
      session.status = "processing";
      broadcastAgent(agentId, {
        type: "agent-tab:init",
        agentId,
        model: msg.model,
        sessionId: msg.session_id,
      });
      // Cache available models while query process is alive
      if (session.queryRef) {
        session.queryRef.supportedModels().then((models: any[]) => {
          session.cachedModels = models || [];
          broadcastAgent(agentId, {
            type: "agent-tab:models_available",
            agentId,
            models: session.cachedModels,
          });
        }).catch(() => {});
      }
    }

    if (msg.subtype === "task_started") {
      broadcastAgent(agentId, {
        type: "agent-tab:task_started",
        agentId,
        taskId: msg.task_id,
        description: msg.description,
      });
    }

    if (msg.subtype === "task_progress") {
      broadcastAgent(agentId, {
        type: "agent-tab:task_progress",
        agentId,
        taskId: msg.task_id,
        description: msg.description,
        lastTool: msg.last_tool_name,
        summary: msg.summary,
      });
      if (msg.summary) {
        broadcastAgent(agentId, {
          type: "agent-tab:sprite_phrase",
          agentId,
          phrase: msg.summary.slice(0, 80),
        });
      }
    }

    if (msg.subtype === "task_notification") {
      broadcastAgent(agentId, {
        type: "agent-tab:task_done",
        agentId,
        taskId: msg.task_id,
        status: msg.status,
        summary: msg.summary,
      });
    }

    if (msg.subtype === "compact_boundary") {
      broadcastAgent(agentId, {
        type: "agent-tab:compact",
        agentId,
      });
    }

    if (msg.subtype === "hook_started" || msg.subtype === "hook_progress" || msg.subtype === "hook_response") {
      broadcastAgent(agentId, {
        type: "agent-tab:hook_event",
        agentId,
        hookEvent: msg.subtype,
        hookName: (msg as any).hook_name,
      });
    }

    if (msg.subtype === "files_persisted") {
      broadcastAgent(agentId, {
        type: "agent-tab:files_persisted",
        agentId,
        userMessageId: (msg as any).user_message_id,
        files: (msg as any).files || [],
      });
    }

    return;
  }

  if (msg.type === "user") {
    const content = msg.message?.content || msg.content || [];
    if (Array.isArray(content)) {
      for (const block of content) {
        if (block.type === "tool_result" && block.content) {
          const resultText = typeof block.content === "string"
            ? block.content
            : Array.isArray(block.content)
              ? block.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n")
              : "";
          if (resultText && resultText.length > 0) {
            broadcastAgent(agentId, {
              type: "agent-tab:tool_result",
              agentId,
              toolUseId: block.tool_use_id,
              result: resultText.slice(0, 2000),
            });
          }
        }
      }
    }
    return;
  }

  if (msg.type === "assistant") {
    session.status = "processing";
    const content = msg.message?.content || [];
    // Collect assistant text for learning extraction
    const assistantText = content
      .filter((b: any) => b.type === "text")
      .map((b: any) => b.text as string)
      .join("");
    if (assistantText) {
      session.messages.push({ role: "assistant", content: assistantText });
      // Record full assistant text for session restore AND broadcast as fallback
      // (streaming deltas may not arrive reliably, so always send the full text too)
      broadcastAgent(agentId, { type: "agent-tab:assistant_full", agentId, text: assistantText });
      // Try to extract explicit sprite phrase block first
      const spriteMatch = assistantText.match(/```sprite\s*\n(.+?)\n\s*```/);
      if (spriteMatch) {
        const phrase = spriteMatch[1].trim().slice(0, 80);
        if (phrase) {
          broadcastAgent(agentId, {
            type: "agent-tab:sprite_phrase",
            agentId,
            phrase,
          });
        }
      } else {
        // Fallback: first 12 words of clean text
        const shortPhrase = assistantText.replace(/[#*`_>\[\]]/g, '').trim().split(/\s+/).slice(0, 12).join(' ');
        if (shortPhrase) {
          broadcastAgent(agentId, {
            type: "agent-tab:sprite_phrase",
            agentId,
            phrase: shortPhrase.length > 80 ? shortPhrase.slice(0, 77) + '...' : shortPhrase,
          });
        }
      }
      // Fire-and-forget voice synthesis for this agent's response
      const agentPersonality = getPersonality(session.agentType, session.agentType, '');
      processForVoice({
        agentId: session.agentType,
        chatId: session.agentType,
        agentName: agentPersonality.displayName,
        role: agentPersonality.title,
        archetype: agentPersonality.archetype,
        gender: agentPersonality.gender,
        responseText: assistantText,
        voiceName: agentPersonality.archetype,
      }).catch((err) => console.error("[voice] Agent voice failed:", err));
    }
    for (const block of content) {
      // Text is handled by stream_event deltas (includePartialMessages: true)
      // Only process tool_use blocks here to avoid duplicate text
      if (block.type === "tool_use") {
        const toolInput = (block.input || {}) as Record<string, unknown>;
        const rawFilePath = (toolInput.file_path as string) || (toolInput.path as string) || undefined;
        const relPath = toRelativePath(rawFilePath, session.projectPath);
        broadcastAgent(agentId, {
          type: "agent-tab:tool_use",
          agentId,
          toolName: block.name,
          filePath: relPath,
          toolSummary: summarizeTool(block.name, toolInput),
          // Diff data for Edit tool
          oldString: block.name === "Edit" ? (toolInput.old_string as string) : undefined,
          newString: block.name === "Edit" ? (toolInput.new_string as string) : undefined,
          // Content for Write tool
          writeContent: block.name === "Write" ? ((toolInput.content as string) || "").slice(0, 500) : undefined,
        });

        // Update sprite phrase with what the agent is doing
        const toolPhrase = toolSpritePhrase(block.name, relPath, toolInput);
        if (toolPhrase) {
          broadcastAgent(agentId, {
            type: "agent-tab:sprite_phrase",
            agentId,
            phrase: toolPhrase,
          });
        }
      }
    }
    return;
  }

  if (msg.type === "result") {
    if (msg.subtype === "success") {
      const resultText: string = msg.result || "";

      // Always keep session alive for follow-up conversation
      // User can explicitly stop the agent when done
      session.status = "waiting_input";

      updateAgentState(session.agentType, "waiting_input");
      broadcast({ type: "agent:state-change", agentId: session.agentType, state: "waiting_input" });

      updateAgentStatus(session.projectPath, session.agentType, {
        state: "waiting_input",
        lastDuration: msg.duration_ms,
        totalCost: msg.total_cost_usd || 0,
      }).catch(() => {});

      // Record successful run for activity tracking
      recordAgentRun(session.projectPath, session.agentType, {
        timestamp: new Date().toISOString(),
        prompt: session.prompt,
        duration: msg.duration_ms || 0,
        cost: msg.total_cost_usd || 0,
        result: "success",
        summary: resultText.slice(0, 300),
      }).catch(() => {});

      // Store last result info for when agent is explicitly stopped
      (session as any).lastResultDuration = msg.duration_ms;
      (session as any).lastResultCost = msg.total_cost_usd;
      (session as any).lastResultText = resultText;

      broadcastAgent(agentId, {
        type: "agent-tab:result",
        agentId,
        result: resultText,
        isError: false,
        duration: msg.duration_ms,
        cost: msg.total_cost_usd,
        waitingInput: true,
      });

      // NOTE: CLI is NOT notified here — notification happens when process
      // actually dies (auto-close, archive, or stop). This lets the user
      // continue chatting with the agent if the response has questions.

      // Auto-close session after 2 minutes of idle.
      // Process is killed AND tab is dismissed (frontend removes it).
      // User can click "Archive" button BEFORE this to keep the tab for analysis.
      // If the user sends a follow-up message, the timer is cancelled.
      (session as any).autoCloseTimer = setTimeout(async () => {
        if (session.status === "waiting_input") {
          console.log(`[agent:${agentId}] Auto-closing after 2min idle (no archive requested)`);
          // Save fallback report before killing the process
          await saveAutoReport(session as any);
          session.abortController.abort();
          if (session.queryRef && typeof (session.queryRef as any).abort === "function") {
            try { (session.queryRef as any).abort(); } catch { /* ignore */ }
          }
          session.status = "done";
          cleanupSessionPermissions(agentId);
          const aggregated = computeAggregateState(session.agentType);
          const visualState = aggregated === "done" || aggregated === "failed" ? "idle" : aggregated;
          updateAgentState(session.agentType, visualState);
          broadcast({ type: "agent:state-change", agentId: session.agentType, state: visualState });
          broadcastAgent(agentId, {
            type: "agent-tab:auto_closed",
            agentId,
          });
          // NOW notify CLI — compact, no result text
          notifyCliAgentDone(session.agentType, "auto-close");
        }
      }, 2 * 60 * 1000);
    } else {
      // Error subtypes: error_max_turns, error_during_execution, etc.
      session.status = "error";

      updateAgentStatus(session.projectPath, session.agentType, {
        state: "failed",
        totalCost: msg.total_cost_usd || 0,
      }).catch(() => {});

      recordAgentRun(session.projectPath, session.agentType, {
        timestamp: new Date().toISOString(),
        prompt: session.prompt,
        duration: 0,
        cost: msg.total_cost_usd || 0,
        result: "error",
        summary: (msg.errors || []).join("; ").slice(0, 300),
      }).catch(() => {});

      const errorText = msg.subtype === "error_max_turns"
        ? `Agente detenido: límite de ${50} turnos alcanzado`
        : msg.subtype === "error_max_budget_usd"
        ? `Agente detenido: límite de presupuesto ($5.00) alcanzado`
        : (msg.errors || []).join("\n") || "Error";

      broadcastAgent(agentId, {
        type: "agent-tab:result",
        agentId,
        result: errorText,
        isError: true,
        duration: 0,
        cost: msg.total_cost_usd,
        waitingInput: false,
      });
    }
    return;
  }

  // Stream events — partial token streaming for real-time text display
  if (msg.type === "stream_event") {
    const event = msg.event;
    if (event?.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
      // Stream partial text to frontend (broadcast only, don't record deltas)
      broadcast({
        type: "agent-tab:assistant",
        agentId,
        text: event.delta.text,
      } as any);
    }
    return;
  }

  // Rate limit — broadcast so frontend shows waiting state
  if (msg.type === "rate_limit_event") {
    broadcastAgent(agentId, {
      type: "agent-tab:rate_limit",
      agentId,
      retryAfter: (msg as any).retry_after_ms || 30000,
    });
    return;
  }

  // Prompt suggestions from SDK
  if (msg.type === "prompt_suggestion") {
    broadcastAgent(agentId, {
      type: "agent-tab:prompt_suggestion",
      agentId,
      suggestions: (msg as any).suggestions || [],
    });
    return;
  }

  // Tool use summary
  if (msg.type === "tool_use_summary") {
    const toolSummary = (msg as any).summary || "";
    broadcastAgent(agentId, {
      type: "agent-tab:tool_summary",
      agentId,
      summary: toolSummary,
    });
    if (toolSummary) {
      broadcastAgent(agentId, {
        type: "agent-tab:sprite_phrase",
        agentId,
        phrase: toolSummary.slice(0, 80),
      });
    }
    return;
  }
}

// ─── Internal: Learning Extraction ──────────────────────

async function extractLearningsFromSession(agentId: string, session: AgentSession): Promise<void> {
  const state = getState();
  if (!state) return;

  // Get existing memory to avoid duplicates
  const agentMem = await readAgentMemory(state.path, session.agentType);
  const globalFiles = await listMemoryFiles(state.path);
  const existingMemory = [
    ...globalFiles.map((f) => f.content),
    agentMem?.content || "",
  ].join("\n");

  const agentMeta = state.agents.get(session.agentType);
  const agentName = agentMeta?.name || session.agentType;

  const proposals = await extractLearnings(
    session.agentType,
    agentName,
    session.prompt,
    session.messages,
    existingMemory,
    async (prompt: string) => {
      let result = "";
      const ac = new AbortController();
      const timeout = setTimeout(() => ac.abort(), 15000);
      try {
        const q = query({
          prompt,
          options: {
            abortController: ac,
            maxTurns: 1,
            permissionMode: "bypassPermissions",
            allowDangerouslySkipPermissions: true,
            model: "claude-sonnet-4-6",
            disallowedTools: ["Agent", "Read", "Write", "Edit", "Bash", "Grep", "Glob", "WebSearch", "WebFetch"],
            systemPrompt: "You are a knowledge extraction assistant. You only output valid JSON arrays. No markdown fences. No explanations.",
          },
        });
        for await (const msg of q) {
          if (ac.signal.aborted) break;
          if (msg.type === "result") {
            const text = (msg as any).result;
            if (typeof text === "string") result = text;
          }
        }
      } finally {
        clearTimeout(timeout);
      }
      return result;
    },
  );

  if (proposals.length > 0) {
    for (const p of proposals) {
      addPendingLearning(state.path, p);
    }
    console.log(`[agent:${agentId}] Extracted ${proposals.length} learning proposals`);
    broadcast({
      type: "memory:learning-ready",
      count: proposals.length,
      agentName: agentMeta?.name || session.agentType,
    });
  }
}

// ─── Internal: Session Digest ───────────────────────────

async function generateSessionDigest(agentId: string, session: AgentSession): Promise<SessionDigest | null> {
  const state = getState();
  if (!state) return null;
  if (session.messages.length < 2) return null;

  try {
    const digestPrompt = buildDigestPrompt(
      session.agentType,
      session.prompt,
      session.messages,
    );

    let result = "";
    const ac = new AbortController();
    const timeout = setTimeout(() => ac.abort(), 15000);

    try {
      const q = query({
        prompt: digestPrompt,
        options: {
          abortController: ac,
          maxTurns: 1,
          permissionMode: "bypassPermissions",
          allowDangerouslySkipPermissions: true,
          model: "claude-sonnet-4-6",
          disallowedTools: ["Agent", "Read", "Write", "Edit", "Bash", "Grep", "Glob", "WebSearch", "WebFetch"],
          systemPrompt: "You are a session summarizer. Output ONLY valid JSON. No markdown fences. No explanations.",
        },
      });

      for await (const msg of q) {
        if (ac.signal.aborted) break;
        if (msg.type === "result") {
          const text = (msg as any).result;
          if (typeof text === "string") result = text;
        }
      }
    } finally {
      clearTimeout(timeout);
    }

    const duration = Date.now() - session.startedAt;
    const digest = parseDigestResponse(result, agentId, session.agentType, session.prompt, duration);
    if (!digest) return null;

    await saveDigest(state.path, digest);
    console.log(`[agent:${agentId}] Session digest saved`);
    return digest;
  } catch (err) {
    console.error(`[agent:${agentId}] Failed to generate session digest:`, err);
    return null;
  }
}

// ─── Internal: Exit Handling ─────────────────────────────

function handleAgentExit(agentId: string, code: number): void {
  const session = agents.get(agentId);
  if (!session) return;

  console.log(`[agent:${agentId}] Finished (code: ${code})`);

  if (session.status === "waiting_input") {
    console.log(`[agent:${agentId}] Waiting for user input — keeping state`);
    broadcastAgent(agentId, {
      type: "agent-tab:exit",
      agentId,
      code,
      status: "waiting_input",
    });
    return;
  }

  if (session.status !== "done" && session.status !== "error") {
    session.status = code === 0 ? "done" : "error";
  }
  updateStoreStatus(agentId, session.status);

  const aggregated = computeAggregateState(session.agentType);
  updateAgentState(session.agentType, aggregated);
  broadcast({ type: "agent:state-change", agentId: session.agentType, state: aggregated });

  if (!hasActiveSibling(session.agentType, agentId)) {
    setTimeout(() => {
      const recheck = agents.get(agentId);
      if (recheck?.status === "waiting_input") return;
      if (!hasActiveSibling(session.agentType, agentId)) {
        updateAgentState(session.agentType, "idle");
        broadcast({ type: "agent:state-change", agentId: session.agentType, state: "idle" });
      }
    }, 10000);
  }

  broadcastAgent(agentId, {
    type: "agent-tab:exit",
    agentId,
    code,
    status: code === 0 ? "done" : "error",
  });

  // Write completion to daily activity log (only for normal exit, not for abort/cancel which are handled elsewhere)
  if (code === 0) {
    writeEntry({
      actor: session.agentType,
      type: "report",
      summary: `${session.agentType} completó su trabajo`,
      status: "success",
    }).then(written => {
      broadcast({ type: "activity:new-entry", entry: written } as any);
    }).catch(() => {});

    // CLI notification now happens in the result handler above (waiting_input path)
  }

  // Generate session digest + extract learnings (fire and forget, parallel)
  if (code === 0 && session.messages.length > 2) {
    generateSessionDigest(agentId, session).then((digest) => {
      if (digest) (session as any).lastDigest = digest;
    }).catch(() => {});
    extractLearningsFromSession(agentId, session).catch(() => {});
  }

  cleanupSessionPermissions(agentId);
}

function broadcastAgent(agentId: string, event: any): void {
  broadcast(event);
  recordAgentEvent(agentId, event);
}

// ─── Agent → CLI Notification (Queue-based) ────────────

const cliNotifyQueue: Array<{ agentType: string; message: string }> = [];
let cliNotifyProcessing = false;
let cliNotifyTimer: ReturnType<typeof setTimeout> | null = null;

async function processCliNotifyQueue(): Promise<void> {
  if (cliNotifyProcessing || cliNotifyQueue.length === 0) return;
  cliNotifyProcessing = true;
  cliNotifyTimer = null;

  try {
    const { sendMessage, isCliInitialized, isCliRunning } = await getCliModule();
    if (!isCliInitialized()) {
      console.log(`[notify-cli] CLI not initialized, dropping ${cliNotifyQueue.length} notifications`);
      cliNotifyQueue.length = 0;
      return;
    }

    // Wait for CLI to be free
    let attempts = 0;
    while (isCliRunning() && attempts < 30) {
      await new Promise(r => setTimeout(r, 2000));
      attempts++;
    }
    if (attempts >= 30) {
      console.log(`[notify-cli] CLI busy too long, dropping ${cliNotifyQueue.length} notifications`);
      cliNotifyQueue.length = 0;
      return;
    }

    // Drain ALL queued notifications into ONE message
    const items = cliNotifyQueue.splice(0, cliNotifyQueue.length);
    const combined = items.map(i => i.message).join("\n\n");
    const agents = items.map(i => i.agentType).join(", ");
    console.log(`[notify-cli] Sending batched notification for [${agents}]`);

    try {
      await sendMessage(combined);
      console.log(`[notify-cli] Batched notification sent (${items.length} agents)`);
    } catch (err) {
      console.error(`[notify-cli] sendMessage failed:`, err);
    }
  } catch (err) {
    console.error(`[notify-cli] Failed to load CLI module:`, err);
  } finally {
    cliNotifyProcessing = false;
  }
}

/**
 * Notify CLI that an agent's process has ended.
 * NO result text — the agent's workspace has all reports/artifacts.
 * CLI can check the workspace if needed via MCP tools.
 */
function notifyCliAgentDone(agentType: string, reason: string): void {
  const session = Array.from(agents.values()).find(
    (s) => s.agentType === agentType && (s.status === "done" || s.status === "archived"),
  );
  const digest: SessionDigest | undefined = (session as any)?.lastDigest;

  let message: string;
  if (reason === "detenido" || reason === "archivado") {
    message = `[Sistema] El agente ${agentType} fue ${reason} antes de completar. Revisa su escritorio con listWorkspaceArtifacts si necesitas resultados parciales.`;
  } else if (digest) {
    message = formatDigestForNotification(digest);
  } else {
    message = `[Sistema] El agente ${agentType} completó su trabajo. Usa listWorkspaceArtifacts para revisar resultados.`;
  }

  cliNotifyQueue.push({ agentType, message });
  if (cliNotifyTimer) clearTimeout(cliNotifyTimer);
  cliNotifyTimer = setTimeout(() => processCliNotifyQueue(), 3000);
}
