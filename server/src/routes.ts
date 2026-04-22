import { Router } from "express";
import { access, readdir } from "fs/promises";
import { basename, join } from "path";
import type { AgentState, AgentPersonality } from "@oficina/shared";
import { scanProject, scanBuiltInAgents } from "./scanner.js";
import { getState, setState, agentsFromMeta, setProject, removeProject } from "./state.js";
import { startWatcher } from "./watcher.js";
import { broadcast } from "./ws.js";
import { initCli, sendMessage, stopCli, abortCliMessage, isCliRunning, setSessionForResume, setCliModel, getCliModels, getCliCurrentModel, rewindCli, forkCliSession } from "./cli.js";
import { initSessionStore, loadFromDisk as loadSessionsFromDisk, clearAgentSession } from "./session-store.js";
import { launchAgent, sendToAgent, stopAgent, completeAgent, archiveAgent, getAgentSessions, getAgentSession, hasActiveSession, rewindAgent, forkAgentSession, stopAgentTask, setAgentModel, getAvailableModels, getAvailableAgents } from "./agent-process.js";
import { resolvePermission, allowAllForSession } from "./permissions.js";
import { initOfficeForProject, readOfficeConfig, writeOfficeConfig, readOfficeStatus, updateAgentStatus, getDailyReport, getAgentReport } from "./office-config.js";
import { createGitHubRoutes } from "./github-routes.js";
import { createGitStagingRoutes } from "./git-staging-routes.js";
import { createTerminalRoutes } from "./terminal-routes.js";
import { createEditorRoutes } from "./editor-routes.js";
import { createEditorAIRoutes } from "./editor-ai-routes.js";
import { createStashRoutes } from "./stash-routes.js";
import { createWorkspaceRoutes } from "./workspace-routes.js";
import { createPtyRoutes } from "./pty-routes.js";
import { createPostmanRoutes } from "./postman-routes.js";
import { getAllModels } from "./model-registry.js";
import {
  sendCompanionMessage,
  getCompanionHistory,
  isCompanionBusy,
  clearCompanionHistory,
  abortCompanion,
} from "./companion/companion-session.js";
import { isLMStudioAvailable } from "./providers/lmstudio-provider.js";
import { warmupNow, getCompanionModelStatus } from "./companion/warmup.js";
import {
  addSegment as addMeetingSegment,
  getSegments as getMeetingSegments,
  formatTranscript as formatMeetingTranscript,
  formatSegments as formatMeetingSlice,
  getUnprocessedSegments,
  markProcessed,
  startMeeting as markMeetingStart,
  stopMeeting as markMeetingStop,
  getMeetingStatus,
  clearSegments as clearMeetingSegments,
  formatMeetingMemory,
  getMeetingMemory,
  getMeetingDispatches,
  getSegments as getAllMeetingSegments,
  getMeetingStartedAt,
  consumePendingMeetingSeed,
  setPendingMeetingSeed,
  isMeetingActive,
  getCurrentMeetingId,
  clearCurrentMeetingId,
} from "./companion/meeting-buffer.js";
import {
  saveMeetingToHistory,
  listMeetings,
  loadMeeting,
  loadMeetingReport,
  regenerateMeetingReport,
  deleteMeeting,
  renameMeeting,
  listMeetingFiles,
  ensureMeetingFilesDir,
} from "./companion/meeting-history.js";
import multer from "multer";
import { writeFile as writeFileAsync, unlink as unlinkAsync } from "fs/promises";
import { join as joinPath, basename as baseName } from "path";
import { generatePhrase } from "./phraseGenerator.js";
import { getPersonality } from "@oficina/shared";
import { scanProjectHealth } from "./project-scanner.js";
import { analyzeProject } from "./project-analyzer.js";
import {
  initMemory,
  readMemoryFile,
  writeMemoryFile,
  listMemoryFiles,
  getPendingLearnings,
  approveLearning,
  discardLearning,
  updatePendingLearning,
  listWorkflows,
  parseWorkflowYaml,
  validateWorkflow,
  startWorkflow,
  resolveGate,
  getActiveWorkflows,
  cancelWorkflow,
  createAgentBridge,
  getAllProjectSummaries,
  getProjectSummary,
} from "./engine/index.js";

export function createRoutes(): Router {
  const router = Router();

  router.post("/api/connect", async (req, res) => {
    const { path: projectPath } = req.body;

    if (!projectPath || typeof projectPath !== "string") {
      res.status(400).json({ error: "path_required" });
      return;
    }

    try {
      await access(projectPath);
    } catch {
      res.status(400).json({ error: "path_not_found" });
      return;
    }

    // Use setState (which delegates to setProject) so other connected projects are not destroyed
    const projectMetas = await scanProject(projectPath);
    const builtInMetas = await scanBuiltInAgents();
    // Built-in first, project agents override on ID collision (Map.set last wins)
    const metas = [...builtInMetas, ...projectMetas];
    const agents = agentsFromMeta(metas);
    const watcher = startWatcher(projectPath);
    const name = basename(projectPath);

    setState({ path: projectPath, name, agents, watcher });
    // Initialize office config for this project
    const officeConfig = await initOfficeForProject(projectPath, name, metas);
    await initMemory(projectPath);
    // Initialize session store for reconnect persistence
    initSessionStore(projectPath);
    await loadSessionsFromDisk();

    // Build director personality and agent personalities for the client
    const directorP = getPersonality("cli-director", "cli-director", "gerente de oficina");
    const directorConfig = {
      characterKey: directorP.characterKey,
      displayName: directorP.displayName,
      title: directorP.title,
    };
    const agentPersonalities: Record<string, AgentPersonality> = {};
    for (const m of metas) {
      // Use same args as scanner (id as name, empty role) so hash is consistent
      agentPersonalities[m.id] = getPersonality(m.id, m.id, "");
    }

    broadcast({ type: "project:connected", projectName: name, agents: metas });
    res.json({ projectName: name, agents: metas, officeConfig, directorConfig, agentPersonalities });
  });

  router.get("/api/agents", (_req, res) => {
    const state = getState();
    if (!state) {
      res.json({ agents: [] });
      return;
    }
    res.json({ agents: Array.from(state.agents.values()) });
  });

  router.get("/api/status", (_req, res) => {
    const state = getState();
    if (!state) {
      res.json({ connected: false });
      return;
    }
    res.json({
      connected: true,
      projectName: state.name,
      projectPath: state.path,
      agents: Array.from(state.agents.values()),
    });
  });

  router.post("/api/hooks/agent-event", (req, res) => {
    const body = req.body;
    const state = getState();

    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }

    // Claude Code HTTP hooks send different shapes depending on the hook type:
    // SubagentStart: { hook_type, session_id, agent_name, ... }
    // SubagentStop: { hook_type, session_id, agent_name, ... }
    // PostToolUse Agent: { hook_type, tool_name, tool_input: { subagent_type, description, ... }, tool_output, ... }
    // Our own manual events: { event, agentId, payload }

    let event: string;
    let agentId: string;
    let toolName: string | undefined;

    if (body.hook_type === "SubagentStart") {
      event = "agent:start";
      agentId = body.agent_name || body.subagent_type || "unknown";
      toolName = "Agent";
    } else if (body.hook_type === "SubagentStop") {
      event = "agent:complete";
      agentId = body.agent_name || body.subagent_type || "unknown";
      toolName = "Agent";
    } else if (body.hook_type === "PostToolUse" && body.tool_name === "Agent") {
      event = "agent:start";
      agentId = body.tool_input?.subagent_type || body.tool_input?.description || "unknown";
      toolName = "Agent";
    } else if (body.event) {
      // Our own manual format
      event = body.event;
      agentId = body.agentId || "unknown";
      toolName = body.payload?.toolName;
    } else {
      // Unknown format — log it for debugging
      console.log("[hook] unknown format:", JSON.stringify(body).slice(0, 200));
      res.json({ ok: true, matched: null, format: "unknown" });
      return;
    }

    const matchedAgent = findAgent(state, agentId);

    const stateMap: Record<string, AgentState> = {
      "agent:start": "working",
      "agent:complete": "done",
      "agent:error": "failed",
    };

    if (matchedAgent && stateMap[event]) {
      // Don't override "working" if the agent has active process sessions
      const targetState = stateMap[event];
      if ((targetState === "done" || targetState === "failed" || targetState === "idle") && hasActiveSession(matchedAgent.id)) {
        console.log(`[hook] ${matchedAgent.id} → keeping "working" (active sessions exist, ignoring ${event})`);
      } else {
        matchedAgent.state = targetState;
        broadcast({ type: "agent:state-change", agentId: matchedAgent.id, state: matchedAgent.state });
        console.log(`[hook] ${matchedAgent.id} → ${matchedAgent.state} (from ${event})`);
      }
    } else {
      console.log(`[hook] ${event} for "${agentId}" — no match found`);
    }

    if (matchedAgent && event === "agent:progress" && body.payload?.progress) {
      matchedAgent.progress = body.payload.progress;
      broadcast({ type: "agent:progress", agentId: matchedAgent.id, progress: matchedAgent.progress! });
    }

    // Broadcast activity
    broadcast({
      type: "activity",
      event,
      agentId: matchedAgent?.id || agentId,
      agentName: matchedAgent?.name || agentId,
      timestamp: new Date().toISOString(),
      toolName,
    } as any);

    res.json({ ok: true, matched: matchedAgent?.id || null, event });
  });

  // ─── Project Discovery ────────────────────────────────

  router.get("/api/discover", async (_req, res) => {
    // Scan common dev directories for projects with .claude/agents/
    const home = process.env.HOME || "/Users/" + process.env.USER;
    const searchDirs = [
      join(home, "Development"),
      join(home, "Projects"),
      join(home, "dev"),
      join(home, "projects"),
      join(home, "code"),
      join(home, "workspace"),
      join(home, "Documents", "Development"),
    ];

    const projects: Array<{ name: string; path: string; agentCount: number }> = [];

    for (const dir of searchDirs) {
      try {
        await access(dir);
        const entries = await readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
          const projectPath = join(dir, entry.name);
          const agentsDir = join(projectPath, ".claude", "agents");
          try {
            await access(agentsDir);
            const agentFiles = await readdir(agentsDir);
            const mdCount = agentFiles.filter((f: string) => f.endsWith(".md")).length;
            if (mdCount > 0) {
              projects.push({ name: entry.name, path: projectPath, agentCount: mdCount });
            }
          } catch {
            // No .claude/agents — skip
          }
        }
      } catch {
        // Dir doesn't exist — skip
      }
    }

    res.json({ projects });
  });

  router.post("/api/analyze-project", async (req, res) => {
    const { path: projectPath } = req.body;
    if (!projectPath) { res.status(400).json({ error: "path required" }); return; }
    try {
      const analysis = await analyzeProject(projectPath);
      res.json(analysis);
    } catch (e) {
      res.status(500).json({ error: "analysis failed" });
    }
  });

  router.post("/api/resolve-folder", async (req, res) => {
    const { folderName } = req.body;
    if (!folderName) { res.status(400).json({ error: "folderName required" }); return; }

    const home = process.env.HOME || "/Users/" + process.env.USER;
    const searchDirs = [
      join(home, "Development"),
      join(home, "Projects"),
      join(home, "dev"),
      join(home, "projects"),
      join(home, "code"),
      join(home, "workspace"),
      join(home, "Documents", "Development"),
      join(home, "Desktop"),
      join(home, "Documents"),
    ];

    for (const dir of searchDirs) {
      const candidate = join(dir, folderName);
      try {
        await access(candidate);
        res.json({ path: candidate });
        return;
      } catch {}
    }

    res.json({ path: null });
  });

  // Open native OS folder picker dialog
  router.post("/api/pick-folder", async (_req, res) => {
    const { execSync } = await import("child_process");
    const platform = process.platform;

    try {
      let folderPath: string | null = null;

      if (platform === "darwin") {
        // macOS: use osascript to open native Finder dialog
        const result = execSync(
          `osascript -e 'POSIX path of (choose folder with prompt "Selecciona el proyecto")'`,
          { encoding: "utf-8", timeout: 60000 },
        ).trim();
        // Remove trailing slash
        folderPath = result.endsWith("/") ? result.slice(0, -1) : result;
      } else if (platform === "linux") {
        // Linux: try zenity or kdialog
        try {
          folderPath = execSync(`zenity --file-selection --directory --title="Selecciona el proyecto"`, { encoding: "utf-8", timeout: 60000 }).trim();
        } catch {
          folderPath = execSync(`kdialog --getexistingdirectory ~`, { encoding: "utf-8", timeout: 60000 }).trim();
        }
      } else {
        // Windows: PowerShell folder browser
        const ps = `Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = 'Selecciona el proyecto'; if ($f.ShowDialog() -eq 'OK') { $f.SelectedPath }`;
        folderPath = execSync(`powershell -Command "${ps}"`, { encoding: "utf-8", timeout: 60000 }).trim();
      }

      if (folderPath) {
        res.json({ path: folderPath });
      } else {
        res.json({ path: null, cancelled: true });
      }
    } catch {
      // User cancelled the dialog or command failed
      res.json({ path: null, cancelled: true });
    }
  });

  // ─── Multi-Project Routes ─────────────────────────────

  router.get("/api/projects", async (_req, res) => {
    const summaries = await getAllProjectSummaries();
    return res.json({ projects: summaries });
  });

  router.get("/api/projects/summary", async (req, res) => {
    const projectPath = req.query.path as string;
    if (!projectPath) return res.status(400).json({ error: "path query param required" });
    const summary = await getProjectSummary(projectPath);
    if (!summary) return res.status(404).json({ error: "Project not found" });
    return res.json(summary);
  });

  router.post("/api/disconnect", async (req, res) => {
    const state = getState();
    const { projectPath } = req.body;
    const path = projectPath || state?.path;
    if (!path) return res.status(400).json({ error: "No project to disconnect" });
    removeProject(path);
    return res.json({ ok: true });
  });

  // ─── Office Config Routes ─────────────────────────────

  router.get("/api/office/config", async (_req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no_project" }); return; }
    const config = await readOfficeConfig(state.path);
    res.json(config || { error: "no_config" });
  });

  router.get("/api/office/status", async (_req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no_project" }); return; }
    const status = await readOfficeStatus(state.path);
    res.json(status || { error: "no_status" });
  });

  router.get("/api/office/agent-profile/:agentId", async (req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no_project" }); return; }
    const config = await readOfficeConfig(state.path);
    let profile = config?.agentProfiles?.[req.params.agentId];

    // Fallback: generate profile on-the-fly if not in config
    if (!profile) {
      // Built-in agents don't have .md files in the project, return a default profile
      const agent = state.agents.get(req.params.agentId);
      if (agent?.builtIn) {
        res.json({
          name: agent.name,
          personality: agent.personality || "professional",
          mood: "professional",
          skills: [],
          triggers: [],
          interactionStyle: "direct",
          idleThoughts: [],
          workingThoughts: [],
          description: agent.role || "",
          howItWorks: [],
          capabilities: [],
          limitations: [],
          userFlows: [],
          dataSourcesUsed: [],
        });
        return;
      }

      try {
        const { analyzeAgent } = await import("./agent-analyzer.js");
        profile = await analyzeAgent(state.path, req.params.agentId);
        // Save it to config for next time
        if (config) {
          config.agentProfiles[req.params.agentId] = profile;
          config.updatedAt = new Date().toISOString();
          await writeOfficeConfig(state.path, config);
        }
      } catch {
        res.status(404).json({ error: "not_found" });
        return;
      }
    }

    res.json(profile);
  });

  router.get("/api/office/health", async (_req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no_project" }); return; }
    const health = await scanProjectHealth(state.path, Array.from(state.agents.values()));
    res.json(health);
  });

  router.get("/api/office/report", async (_req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no_project" }); return; }
    const report = await getDailyReport(state.path);
    res.json(report);
  });

  router.get("/api/office/report/:agentId", async (req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no_project" }); return; }
    const report = await getAgentReport(state.path, req.params.agentId);
    if (!report) { res.status(404).json({ error: "not_found" }); return; }
    res.json(report);
  });

  router.get("/api/office/agent-phrase/:agentId/:situation", async (req, res) => {
    const { agentId, situation } = req.params;
    try {
      const personality = getPersonality(agentId, agentId, "");
      const result = await generatePhrase(agentId, personality.voicePrompt, situation);
      res.json(result);
    } catch (err) {
      console.error(`[agent-phrase] Error for ${agentId}/${situation}:`, err);
      res.status(500).json({ error: "phrase_generation_failed" });
    }
  });

  // ─── File Listing (for @-picker) ─────────────────────

  router.get("/api/files", async (_req, res) => {
    const state = getState();
    if (!state) {
      res.json({ files: [], dirs: [] });
      return;
    }

    try {
      const files: string[] = [];
      const dirs: string[] = [];
      const { readdir: readdirAsync } = await import("fs/promises");
      const { join: joinPath, relative } = await import("path");

      // Only skip node_modules and .git (too heavy, thousands of entries)
      const IGNORE_DIRS = new Set(["node_modules", ".git"]);

      async function scan(dir: string, depth: number) {
        if (depth > 30) return;
        try {
          const entries = await readdirAsync(dir, { withFileTypes: true });
          for (const entry of entries) {
            if (entry.isDirectory() && IGNORE_DIRS.has(entry.name)) continue;
            const fullPath = joinPath(dir, entry.name);
            const rel = relative(state!.path, fullPath);
            if (entry.isDirectory()) {
              dirs.push(rel);
              await scan(fullPath, depth + 1);
            } else {
              files.push(rel);
            }
          }
        } catch {}
      }

      await scan(state.path, 0);
      res.json({ files: files.sort(), dirs: dirs.sort() });
    } catch {
      res.json({ files: [], dirs: [] });
    }
  });

  // ─── CLI Routes ──────────────────────────────────────

  router.post("/api/cli/start", (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    initCli(state.path);
    res.json({ ok: true, projectPath: state.path });
  });

  router.post("/api/cli/send", async (req, res) => {
    const { message, images } = req.body;
    if ((!message || typeof message !== "string") && (!images || !Array.isArray(images) || images.length === 0)) {
      res.status(400).json({ error: "message_required" });
      return;
    }

    // Init CLI if not done yet
    const state = getState();
    if (state) initCli(state.path);

    // If images are attached, enrich the prompt with image references
    let enrichedMessage = message || "";
    if (images && Array.isArray(images) && images.length > 0) {
      const imageRefs = images.map((p: string) => `@${p}`).join(" ");
      enrichedMessage = enrichedMessage
        ? `${enrichedMessage}\n\n[Imagenes adjuntas: ${imageRefs}]\nUsa la herramienta Read para ver las imagenes.`
        : `Analiza estas imagenes: ${imageRefs}\nUsa la herramienta Read para verlas.`;
    }

    sendMessage(enrichedMessage);
    res.json({ ok: true });
  });

  // Image upload for CLI chat
  router.post("/api/cli/upload-image", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no_project_connected" }); return; }

    try {
      const { mkdir, writeFile } = await import("fs/promises");
      const { join } = await import("path");
      const { randomBytes } = await import("crypto");

      const tmpDir = join(state.path, ".claude", "oficina", "tmp");
      await mkdir(tmpDir, { recursive: true });

      // Read raw body as buffer (multipart/form-data)
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", async () => {
        const body = Buffer.concat(chunks);
        const contentType = req.headers["content-type"] || "";

        if (contentType.includes("multipart/form-data")) {
          // Extract boundary
          const boundaryMatch = contentType.match(/boundary=(.+)/);
          if (!boundaryMatch) { res.status(400).json({ error: "invalid_multipart" }); return; }
          const boundary = boundaryMatch[1];
          const parts = body.toString("binary").split(`--${boundary}`);

          for (const part of parts) {
            if (part.includes("filename=")) {
              const filenameMatch = part.match(/filename="([^"]+)"/);
              const ext = filenameMatch ? filenameMatch[1].split(".").pop() : "png";
              const id = randomBytes(6).toString("hex");
              const filename = `upload-${id}.${ext}`;
              const filepath = join(tmpDir, filename);

              // Extract binary data after double CRLF
              const headerEnd = part.indexOf("\r\n\r\n");
              if (headerEnd >= 0) {
                const fileData = Buffer.from(part.slice(headerEnd + 4).replace(/\r\n$/, ""), "binary");
                await writeFile(filepath, fileData);
                const relativePath = `.claude/oficina/tmp/${filename}`;
                res.json({ path: relativePath, filename });
                return;
              }
            }
          }
          res.status(400).json({ error: "no_image_in_body" });
        } else {
          res.status(400).json({ error: "expected_multipart" });
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post("/api/cli/stop", (_req, res) => {
    stopCli();
    res.json({ ok: true });
  });

  router.post("/api/cli/abort", (_req, res) => {
    const aborted = abortCliMessage();
    res.json({ ok: aborted });
  });

  router.get("/api/cli/status", (_req, res) => {
    res.json({ running: isCliRunning() });
  });

  // ─── Agent Process Routes ─────────────────────────────

  router.post("/api/agents/launch", (req, res) => {
    const { agentType, prompt } = req.body;
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    if (!prompt) {
      res.status(400).json({ error: "prompt_required" });
      return;
    }
    const id = launchAgent({
      agentType: agentType || "general",
      prompt,
      projectPath: state.path,
    });
    res.json({ ok: true, agentId: id });
  });

  router.post("/api/agents/:id/send", (req, res) => {
    const { message, images } = req.body;
    if (!message && (!images || !Array.isArray(images) || images.length === 0)) {
      res.status(400).json({ error: "message_required" });
      return;
    }

    // Enrich message with image references (same pattern as CLI)
    let enrichedMessage = message || "";
    if (images && Array.isArray(images) && images.length > 0) {
      const imageRefs = images.map((p: string) => `@${p}`).join(" ");
      enrichedMessage = enrichedMessage
        ? `${enrichedMessage}\n\n[Imagenes adjuntas: ${imageRefs}]\nUsa la herramienta Read para ver las imagenes.`
        : `Analiza estas imagenes: ${imageRefs}\nUsa la herramienta Read para verlas.`;
    }

    const sent = sendToAgent(req.params.id, enrichedMessage);
    res.json({ ok: sent });
  });

  router.post("/api/agents/:id/stop", async (req, res) => {
    const stopped = await stopAgent(req.params.id);
    res.json({ ok: stopped });
  });

  router.post("/api/agents/:id/complete", async (req, res) => {
    const completed = await completeAgent(req.params.id);
    res.json({ ok: completed });
  });

  router.post("/api/agents/:id/archive", async (req, res) => {
    const archived = await archiveAgent(req.params.id);
    res.json({ ok: archived });
  });

  router.post("/api/agents/:id/dismiss", async (req, res) => {
    await stopAgent(req.params.id);
    clearAgentSession(req.params.id);
    res.json({ ok: true });
  });

  router.get("/api/agents/sessions", (_req, res) => {
    res.json({ sessions: getAgentSessions() });
  });

  router.get("/api/agents/sessions/:id", (req, res) => {
    const session = getAgentSession(req.params.id);
    if (!session) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json(session);
  });

  router.post("/api/permit", (req, res) => {
    const { requestId, decision, toolName, allowAll } = req.body;

    if (!requestId || !decision || !toolName) {
      res.status(400).json({ error: "Missing requestId, decision, or toolName" });
      return;
    }

    const resolved = resolvePermission(requestId, decision, toolName, allowAll ?? false);
    if (!resolved) {
      res.status(404).json({ error: "Request not found or expired" });
      return;
    }

    res.json({ ok: true });
  });

  router.post("/api/permit-all", (req, res) => {
    const { sessionKey, agentType } = req.body;
    if (!sessionKey) {
      res.status(400).json({ error: "Missing sessionKey" });
      return;
    }
    const resolved = allowAllForSession(sessionKey, agentType);
    res.json({ ok: true, resolved });
  });

  // ─── Session History Routes ──────────────────────────

  router.get("/api/sessions", async (_req, res) => {
    const state = getState();
    if (!state) { res.json({ sessions: [] }); return; }

    try {
      const { listSessions } = await import("@anthropic-ai/claude-agent-sdk");
      const sessions = await listSessions({ dir: state.path });
      // Return last 20 sessions, sorted by most recent
      const recent = sessions
        .sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))
        .slice(0, 20)
        .map(s => ({
          id: s.sessionId,
          title: s.summary || s.sessionId.slice(0, 8),
          lastModified: s.lastModified,
          branch: s.gitBranch,
        }));
      res.json({ sessions: recent });
    } catch (e) {
      console.error("Failed to list sessions:", e);
      res.json({ sessions: [] });
    }
  });

  router.post("/api/cli/resume", async (req, res) => {
    const { sessionId } = req.body;
    if (!sessionId) { res.status(400).json({ error: "sessionId required" }); return; }

    setSessionForResume(sessionId);
    res.json({ ok: true });
  });

  // ─── Git Routes ──────────────────────────────────────

  // Mount enhanced GitHub API routes and git staging routes (must be before the legacy git routes)
  router.use(createGitHubRoutes());
  router.use(createGitStagingRoutes());
  router.use(createTerminalRoutes());
  router.use(createPtyRoutes());
  router.use(createPostmanRoutes());
  router.use(createEditorRoutes());
  router.use(createEditorAIRoutes());
  router.use(createStashRoutes());
  router.use(createWorkspaceRoutes());

  // NOTE: The original /api/git/status route below is replaced by the enhanced version
  // in git-staging-routes.ts which includes staging area information.
  // router.get("/api/git/status", async (_req, res) => {
  //   const state = getState();
  //   if (!state) { res.json({ error: "no project" }); return; }
  //   try {
  //     const { execSync } = await import("child_process");
  //     const status = execSync("git status --porcelain", { cwd: state.path, encoding: "utf-8" });
  //     const branch = execSync("git branch --show-current", { cwd: state.path, encoding: "utf-8" }).trim();
  //     const files = status.split("\n").filter(Boolean).map(line => ({
  //       status: line.slice(0, 2).trim(),
  //       path: line.slice(3),
  //     }));
  //     res.json({ branch, files, clean: files.length === 0 });
  //   } catch (e) {
  //     res.json({ error: "not a git repo" });
  //   }
  // });

  router.get("/api/git/diff", async (_req, res) => {
    const state = getState();
    if (!state) { res.json({ error: "no project" }); return; }

    try {
      const { execSync } = await import("child_process");
      const diff = execSync("git diff --stat", { cwd: state.path, encoding: "utf-8" });
      res.json({ diff });
    } catch (e) {
      res.json({ error: "git diff failed" });
    }
  });

  router.post("/api/git/commit", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }

    const { message } = req.body;
    if (!message) { res.status(400).json({ error: "message required" }); return; }

    try {
      const { execSync } = await import("child_process");
      execSync("git add -A", { cwd: state.path });
      execSync(`git commit -m "${message.replace(/"/g, '\\"')}"`, { cwd: state.path });
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: "commit failed" });
    }
  });

  router.post("/api/git/revert", async (_req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "no project" }); return; }

    try {
      const { execSync } = await import("child_process");
      execSync("git checkout -- .", { cwd: state.path });
      execSync("git clean -fd", { cwd: state.path });
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: "revert failed" });
    }
  });

  // ─── SDK Control Routes ─────────────────────────────────

  router.post("/api/agents/:id/rewind", async (req, res) => {
    const { userMessageId, dryRun } = req.body;
    if (!userMessageId) {
      res.status(400).json({ error: "userMessageId required" });
      return;
    }
    const result = await rewindAgent(req.params.id, userMessageId, dryRun ?? false);
    res.json({ ok: !!result, result });
  });

  router.post("/api/agents/:id/stop-task/:taskId", async (req, res) => {
    const stopped = await stopAgentTask(req.params.id, req.params.taskId);
    res.json({ ok: stopped });
  });

  router.post("/api/agents/:id/model", (req, res) => {
    const { model } = req.body;
    if (!model) {
      res.status(400).json({ error: "model required" });
      return;
    }
    const changed = setAgentModel(req.params.id, model);
    res.json({ ok: changed });
  });

  router.get("/api/sdk/models", async (req, res) => {
    const agentId = req.query.agentId as string;
    if (agentId) {
      const models = await getAvailableModels(agentId);
      res.json({ models });
      return;
    }
    // Try CLI models
    const models = await getCliModels();
    res.json({ models, currentModel: getCliCurrentModel() });
  });

  // Unified registry — cloud + local (LM Studio). Used by the model selector UI.
  router.get("/api/models", async (_req, res) => {
    try {
      const snapshot = await getAllModels();
      res.json(snapshot);
    } catch (err) {
      console.error("[routes] /api/models failed:", err);
      res.status(500).json({ error: "model_registry_failed" });
    }
  });

  // ─── Companion (local agent, Gemma 4 via LM Studio) ────

  router.get("/api/companion/status", async (_req, res) => {
    const lmStudio = await isLMStudioAvailable();
    const modelStatus = getCompanionModelStatus();
    res.json({
      busy: isCompanionBusy(),
      lmStudio,
      modelId: modelStatus.modelId,
      modelLoaded: modelStatus.modelLoaded,
      history: getCompanionHistory(),
    });
  });

  // Pre-load the companion model on demand. Called by the UI when the chat
  // panel opens so the first user turn doesn't eat the cold-start cost.
  router.post("/api/companion/warmup", async (_req, res) => {
    const result = await warmupNow();
    res.json(result);
  });

  router.get("/api/companion/history", (_req, res) => {
    res.json({ history: getCompanionHistory() });
  });

  router.post("/api/companion/message", async (req, res) => {
    const { text, voice, attachments } = req.body ?? {};
    const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
    const hasText = typeof text === "string" && text.trim().length > 0;
    if (!hasText && !hasAttachments) {
      res.status(400).json({ error: "text_or_attachment_required" });
      return;
    }
    if (isCompanionBusy()) {
      res.status(409).json({ error: "companion_busy" });
      return;
    }
    const cleanAttachments = hasAttachments
      ? attachments
          .filter((a: any) => a && typeof a.data === "string" && (a.kind === "image" || a.kind === "text"))
          .map((a: any) => ({
            kind: a.kind as "image" | "text",
            name: String(a.name ?? "adjunto"),
            data: String(a.data),
          }))
      : undefined;
    sendCompanionMessage(hasText ? text : "(adjuntos)", {
      voice: Boolean(voice),
      attachments: cleanAttachments,
    }).catch((err) => {
      console.error("[routes] companion message failed:", err);
    });
    res.json({ ok: true });
  });

  router.post("/api/companion/abort", (_req, res) => {
    const aborted = abortCompanion();
    res.json({ aborted });
  });

  router.post("/api/companion/clear", (_req, res) => {
    clearCompanionHistory();
    res.json({ ok: true });
  });

  // ─── Meeting mode (system audio + mic capture) ──────

  router.post("/api/companion/meeting/start", async (_req, res) => {
    const state = getState();
    await markMeetingStart(state?.path);
    res.json({ ok: true, status: getMeetingStatus() });
  });

  router.post("/api/companion/meeting/stop", async (_req, res) => {
    // Snapshot current meeting state BEFORE marking stopped, so we save
    // exactly what the user saw. Saving is per-project: if there's no
    // connected project, we just stop in-memory without persisting.
    const state = getState();
    const startedAt = getMeetingStartedAt();
    const segments = getAllMeetingSegments();
    const memory = getMeetingMemory();
    const dispatches = getMeetingDispatches();

    markMeetingStop();

    const activeId = getCurrentMeetingId();
    let saved: { id: string } | null = null;
    if (state && startedAt && segments.length > 0) {
      try {
        const result = await saveMeetingToHistory(
          state.path,
          {
            segments,
            memory,
            dispatches,
            startedAt,
            endedAt: new Date().toISOString(),
          },
          activeId ?? undefined,
        );
        saved = { id: result.id };
      } catch (err) {
        console.error("[routes] save meeting to history failed:", err);
      }
    }
    clearCurrentMeetingId();

    res.json({ ok: true, status: getMeetingStatus(), saved });
  });

  router.post("/api/companion/meeting/clear", (_req, res) => {
    clearMeetingSegments();
    res.json({ ok: true });
  });

  router.get("/api/companion/meeting/status", (_req, res) => {
    res.json(getMeetingStatus());
  });

  router.get("/api/companion/meeting/transcript", (req, res) => {
    const lastN = req.query.lastN ? Number(req.query.lastN) : undefined;
    res.json({
      status: getMeetingStatus(),
      segments: getMeetingSegments(),
      transcript: formatMeetingTranscript({ lastN }),
    });
  });

  router.get("/api/companion/meeting/state", (_req, res) => {
    res.json({
      status: getMeetingStatus(),
      segments: getMeetingSegments(),
      memory: getMeetingMemory(),
      dispatches: getMeetingDispatches(),
    });
  });

  router.post("/api/companion/meeting-segment", (req, res) => {
    const { source, text } = req.body ?? {};
    if (source !== "user" && source !== "others") {
      res.status(400).json({ error: "invalid_source" });
      return;
    }
    if (!text || typeof text !== "string" || text.trim().length === 0) {
      res.status(400).json({ error: "text_required" });
      return;
    }
    const seg = addMeetingSegment(source, text.trim());
    res.json({ ok: true, segment: seg });
  });

  // Manual trigger: "procesa lo que hemos hablado". The instruction stays
  // minimal and aligned with the companion persona — the persona already
  // owns the decision tree (use own tool, or escalate if none fits), we just
  // scope the turn to the meeting and require a memory update at the end.
  router.post("/api/companion/meeting/analyze", async (req, res) => {
    // Incremental by default — only the new segments since the last process.
    // The companion already has earlier turns in its thread history, so
    // re-injecting everything is both wasteful and confusing for the model.
    const full = Boolean(req.body?.full);
    const slice = full ? getMeetingSegments() : getUnprocessedSegments();

    if (slice.length === 0) {
      res.status(400).json({ error: "no_new_segments" });
      return;
    }

    const transcript = full ? formatMeetingTranscript() : formatMeetingSlice(slice);

    const memoryBlock = formatMeetingMemory();

    const instruction: string = typeof req.body?.instruction === "string" && req.body.instruction.trim().length > 0
      ? req.body.instruction.trim()
      : [
          "Analiza los segmentos nuevos de esta reunión y responde al usuario.",
          "Si te pide una acción concreta (anotar, dispatch, buscar), hazla con tu tool. Si no puedes, pásaselo al gerente con escalateToClaude.",
          "Después llama updateMeetingMemory si hay cambios en summary o action items.",
          "Sé breve y directo.",
        ].join("\n");

    // If this meeting was resumed from a past one, the first analyze pulls
    // the past report as context. Consumed once, then cleared.
    const seed = consumePendingMeetingSeed();
    const seedBlock = seed
      ? `=== Contexto de reunión anterior (continuación) ===\nEste es el informe de la reunión previa que estamos continuando. Úsalo como base — NO pidas al usuario que repita lo que ya sabes.\n\n${seed}\n\n`
      : "";

    // Make the companion aware of files attached to the current meeting so
    // it doesn't look blind when the user says "lee el PDF que subí". If the
    // user references a file and the companion needs its content, it escalates
    // to the gerente with the full path (Claude has Read, Qwen doesn't).
    const state2 = getState();
    const activeId2 = getCurrentMeetingId();
    let attachmentsBlock = "";
    if (state2 && activeId2) {
      try {
        const files = await listMeetingFiles(state2.path, activeId2);
        if (files.length > 0) {
          const meetingDir = `${state2.path}/.claude/oficina/meetings/${activeId2}/files`;
          const lines = files.map((f) => `- ${f.name} (${Math.round(f.size / 1024)} KB) — ruta: ${meetingDir}/${f.name}`);
          attachmentsBlock = `\n\n=== Archivos adjuntos a esta reunión ===\nEl usuario ha subido estos archivos. Si necesita que se lean o analicen, escala al gerente con la RUTA ABSOLUTA indicada (él tiene Read, tú no).\n${lines.join("\n")}`;
        }
      } catch {
        /* non-critical */
      }
    }

    const prompt = `${seedBlock}${instruction}\n\n=== Memoria actual ===\n${memoryBlock}${attachmentsBlock}\n\n=== Nuevo ===\n${transcript}`;
    const displayText = full
      ? "Procesar toda la reunión hasta ahora."
      : `Procesar ${slice.length} segmento(s) nuevo(s).`;
    const voice = Boolean(req.body?.voice);
    console.log(
      `[meeting-analyze] segments=${slice.length} full=${full} voice=${voice} ` +
      `promptChars=${prompt.length} attachments=${attachmentsBlock.length > 0 ? "yes" : "no"} ` +
      `resumedSeed=${seed ? "yes" : "no"}`,
    );
    sendCompanionMessage(prompt, { voice, displayText }).catch((err) => {
      console.error("[routes] meeting analyze failed:", err);
    });
    if (!full) markProcessed();
    res.json({ ok: true, segmentsSent: slice.length });
  });

  // ─── Meeting history (persisted past meetings) ──────

  router.get("/api/companion/meetings", async (_req, res) => {
    const state = getState();
    if (!state) {
      res.json({ meetings: [] });
      return;
    }
    const meetings = await listMeetings(state.path);
    res.json({ meetings });
  });

  router.get("/api/companion/meetings/:id", async (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    const meeting = await loadMeeting(state.path, req.params.id);
    if (!meeting) {
      res.status(404).json({ error: "meeting_not_found" });
      return;
    }
    res.json(meeting);
  });

  router.get("/api/companion/meetings/:id/report", async (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    const report = await loadMeetingReport(state.path, req.params.id);
    if (!report) {
      res.status(404).json({ error: "report_not_ready" });
      return;
    }
    res.type("text/markdown").send(report);
  });

  router.post("/api/companion/meetings/:id/regenerate-report", async (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    try {
      const report = await regenerateMeetingReport(state.path, req.params.id);
      if (!report) {
        res.status(404).json({ error: "meeting_not_found" });
        return;
      }
      res.json({ ok: true, report });
    } catch (err: any) {
      console.error("[routes] regenerate report failed:", err);
      res.status(500).json({ error: err.message ?? "regeneration_failed" });
    }
  });

  router.patch("/api/companion/meetings/:id", async (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    const { title } = req.body ?? {};
    if (typeof title !== "string" || title.trim().length === 0) {
      res.status(400).json({ error: "title_required" });
      return;
    }
    const meta = await renameMeeting(state.path, req.params.id, title);
    if (!meta) {
      res.status(404).json({ error: "meeting_not_found" });
      return;
    }
    res.json({ ok: true, meta });
  });

  router.delete("/api/companion/meetings/:id", async (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    const ok = await deleteMeeting(state.path, req.params.id);
    if (!ok) {
      res.status(404).json({ error: "meeting_not_found" });
      return;
    }
    res.json({ ok: true });
  });

  // ─── Meeting file attachments ────────────────────────
  //
  // Files attach only to SAVED meetings (past). For live meetings, stop first
  // to persist; then re-open via Historial and attach there. Keeping the
  // upload path scoped to on-disk meetings avoids races with provisional ids.
  const meetingFileUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB per file
  });

  router.get("/api/companion/meetings/:id/files", async (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    const files = await listMeetingFiles(state.path, req.params.id);
    res.json({ files });
  });

  router.post(
    "/api/companion/meetings/:id/files",
    meetingFileUpload.single("file"),
    async (req, res) => {
      const state = getState();
      if (!state) {
        res.status(400).json({ error: "no_project_connected" });
        return;
      }
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: "no_file" });
        return;
      }
      // Sanitise filename — strip path components, keep extension, cap length.
      const safeName = baseName(file.originalname).replace(/[^\w.\-]+/g, "_").slice(0, 120) || "archivo";

      try {
        const dir = await ensureMeetingFilesDir(state.path, String(req.params.id));
        const finalPath = joinPath(dir, safeName);
        await writeFileAsync(finalPath, file.buffer);
        res.json({ ok: true, file: { name: safeName, size: file.size } });
      } catch (err: any) {
        console.error("[routes] meeting upload failed:", err);
        res.status(500).json({ error: err.message ?? "upload_failed" });
      }
    },
  );

  router.get("/api/companion/meetings/:id/files/:name", async (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    const safeName = baseName(req.params.name);
    const dir = await ensureMeetingFilesDir(state.path, String(req.params.id));
    const filePath = joinPath(dir, safeName);
    res.download(filePath, safeName, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ error: "file_not_found" });
      }
    });
  });

  router.delete("/api/companion/meetings/:id/files/:name", async (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    const safeName = baseName(req.params.name);
    const dir = await ensureMeetingFilesDir(state.path, String(req.params.id));
    const filePath = joinPath(dir, safeName);
    try {
      await unlinkAsync(filePath);
      res.json({ ok: true });
    } catch {
      res.status(404).json({ error: "file_not_found" });
    }
  });

  // Resume from a past meeting. Saves the currently active meeting (if any),
  // then starts a fresh one primed with the past meeting's report as seed
  // context. The first /meeting/analyze of the new meeting will inject the
  // report into the prompt so the companion continues from there.
  router.post("/api/companion/meetings/:id/resume", async (req, res) => {
    const state = getState();
    if (!state) {
      res.status(400).json({ error: "no_project_connected" });
      return;
    }
    const past = await loadMeeting(state.path, req.params.id);
    if (!past) {
      res.status(404).json({ error: "meeting_not_found" });
      return;
    }
    if (!past.report) {
      res.status(409).json({ error: "report_not_ready_yet", message: "El informe de la reunión anterior aún se está generando. Espera unos segundos e intenta de nuevo." });
      return;
    }

    // Save the currently active meeting if one is running.
    if (isMeetingActive()) {
      const startedAt = getMeetingStartedAt();
      const segments = getAllMeetingSegments();
      const activeId = getCurrentMeetingId();
      if (startedAt && segments.length > 0) {
        try {
          await saveMeetingToHistory(
            state.path,
            {
              segments,
              memory: getMeetingMemory(),
              dispatches: getMeetingDispatches(),
              startedAt,
              endedAt: new Date().toISOString(),
            },
            activeId ?? undefined,
          );
        } catch (err) {
          console.error("[routes] save-before-resume failed:", err);
        }
      }
      clearCurrentMeetingId();
      markMeetingStop();
    }

    // Wipe segments / memory / dispatches so the new meeting starts clean.
    clearMeetingSegments();
    await markMeetingStart(state.path);
    setPendingMeetingSeed(past.report, { id: past.meta.id, title: past.meta.title });

    res.json({
      ok: true,
      resumedFrom: { id: past.meta.id, title: past.meta.title },
      status: getMeetingStatus(),
    });
  });

  router.get("/api/sdk/agents", async (req, res) => {
    const agentId = req.query.agentId as string;
    if (agentId) {
      const agents = await getAvailableAgents(agentId);
      res.json({ agents });
      return;
    }
    res.json({ agents: [] });
  });

  router.post("/api/cli/model", (req, res) => {
    const { model } = req.body;
    if (!model) {
      res.status(400).json({ error: "model required" });
      return;
    }
    const changed = setCliModel(model);
    res.json({ ok: changed });
  });

  router.post("/api/cli/rewind", async (req, res) => {
    const { userMessageId, dryRun } = req.body;
    if (!userMessageId) {
      res.status(400).json({ error: "userMessageId required" });
      return;
    }
    const result = await rewindCli(userMessageId, dryRun ?? false);
    res.json({ ok: !!result, result });
  });

  // ─── Fork Session Routes ─────────────────────────────────

  router.post("/api/cli/fork", async (_req, res) => {
    const result = await forkCliSession();
    if (!result) {
      res.status(400).json({ error: "No active session to fork" });
      return;
    }
    res.json({ ok: true, sessionId: result.sessionId });
  });

  router.post("/api/agents/:id/fork", async (req, res) => {
    const result = await forkAgentSession(req.params.id);
    if (!result) {
      res.status(400).json({ error: "No active session to fork" });
      return;
    }
    res.json({ ok: true, sessionId: result.sessionId });
  });

  // ─── Memory Routes ───────────────────────────────────────

  router.get("/api/memory", async (_req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    await initMemory(state.path);
    const files = await listMemoryFiles(state.path);
    res.json({ files });
  });

  // MUST be before /api/memory/:filename
  router.get("/api/memory/pending", async (_req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const pending = getPendingLearnings(state.path);
    res.json({ pending });
  });

  router.get("/api/memory/:filename", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const filename = req.params.filename.replace("--", "/");
    const file = await readMemoryFile(state.path, filename);
    if (!file) { res.status(404).json({ error: "Memory file not found" }); return; }
    res.json(file);
  });

  router.put("/api/memory/:filename", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const { content } = req.body;
    if (typeof content !== "string") { res.status(400).json({ error: "content required" }); return; }
    const filename = req.params.filename.replace("--", "/");
    await writeMemoryFile(state.path, filename, content);
    broadcast({ type: "memory:updated", filename });
    const file = await readMemoryFile(state.path, filename);
    res.json({ ok: true, file });
  });

  router.post("/api/memory/pending/:id", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const { action, content } = req.body;
    const proposalId = req.params.id;

    if (action === "approve") {
      const ok = await approveLearning(state.path, proposalId);
      if (!ok) { res.status(404).json({ error: "Proposal not found" }); return; }
      broadcast({ type: "memory:updated", filename: "approved" });
    } else if (action === "discard") {
      const ok = discardLearning(state.path, proposalId);
      if (!ok) { res.status(404).json({ error: "Proposal not found" }); return; }
    } else if (action === "edit") {
      if (typeof content !== "string") { res.status(400).json({ error: "content required" }); return; }
      const ok = updatePendingLearning(state.path, proposalId, content);
      if (!ok) { res.status(404).json({ error: "Proposal not found" }); return; }
    } else {
      res.status(400).json({ error: "Invalid action. Use: approve, discard, edit" });
      return;
    }
    res.json({ ok: true, remaining: getPendingLearnings(state.path).length });
  });

  // ─── Workflow Routes ─────────────────────────────────────

  router.get("/api/workflows", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const includeContent = req.query.content === "true";
    const workflows = await listWorkflows(state.path, includeContent);
    res.json({ workflows });
  });

  // Validate workflow filename — allows subdirectories (e.g., "deploy/staging.yml")
  const VALID_WF_FILENAME = /^[a-zA-Z0-9_\-\/]+\.ya?ml$/;
  function isValidWfFilename(f: string): boolean {
    return VALID_WF_FILENAME.test(f) && !f.includes("..") && !f.startsWith("/");
  }

  router.post("/api/workflows/save", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const { filename, content } = req.body;
    if (!filename || typeof filename !== "string") { res.status(400).json({ error: "filename required" }); return; }
    if (!content || typeof content !== "string") { res.status(400).json({ error: "content required" }); return; }
    if (!isValidWfFilename(filename)) { res.status(400).json({ error: "Invalid filename" }); return; }
    let wf;
    try {
      wf = parseWorkflowYaml(content);
    } catch (e: unknown) {
      res.status(400).json({ error: `Invalid YAML: ${e instanceof Error ? e.message : String(e)}` }); return;
    }
    const errors = validateWorkflow(wf);
    if (errors.length > 0) { res.status(400).json({ error: errors.join("; ") }); return; }
    const { writeFile, mkdir } = await import("fs/promises");
    const { join: joinPath, dirname: dirnamePath } = await import("path");
    const filePath = joinPath(state.path, ".claude/oficina/workflows", filename);
    await mkdir(dirnamePath(filePath), { recursive: true });
    await writeFile(filePath, content, "utf-8");
    res.json({ ok: true });
  });

  router.get(/^\/api\/workflows\/file\/(.+)$/, async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const filename = req.params[0];
    if (!isValidWfFilename(filename)) { res.status(400).json({ error: "Invalid filename" }); return; }
    const { readFile: readFileFs } = await import("fs/promises");
    const { join: joinPath } = await import("path");
    try {
      const content = await readFileFs(joinPath(state.path, ".claude/oficina/workflows", filename), "utf-8");
      res.json({ filename, content });
    } catch {
      res.status(404).json({ error: "File not found" }); return;
    }
  });

  router.delete(/^\/api\/workflows\/file\/(.+)$/, async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const filename = req.params[0];
    if (!isValidWfFilename(filename)) { res.status(400).json({ error: "Invalid filename" }); return; }
    try {
      const { unlink } = await import("fs/promises");
      const { join: joinPath } = await import("path");
      await unlink(joinPath(state.path, ".claude/oficina/workflows", filename));
      res.json({ ok: true });
    } catch {
      res.status(404).json({ error: "File not found" });
    }
  });

  router.post("/api/workflows/move", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const { from, to } = req.body;
    if (!from || !to || typeof from !== "string" || typeof to !== "string") {
      res.status(400).json({ error: "from and to required" }); return;
    }
    if (!isValidWfFilename(from)) {
      res.status(400).json({ error: `Invalid source filename: ${from}` }); return;
    }
    if (!isValidWfFilename(to)) {
      res.status(400).json({ error: `Invalid target filename: ${to}` }); return;
    }
    try {
      const { rename, mkdir: mkdirFs } = await import("fs/promises");
      const { join: joinPath, dirname: dirnamePath } = await import("path");
      const base = joinPath(state.path, ".claude/oficina/workflows");
      const fromPath = joinPath(base, from);
      const toPath = joinPath(base, to);
      await mkdirFs(dirnamePath(toPath), { recursive: true });
      await rename(fromPath, toPath);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Move failed" });
    }
  });

  router.post("/api/workflows/run", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const { filename, variables } = req.body;
    if (!filename) { res.status(400).json({ error: "filename required" }); return; }
    const launchAndWait = createAgentBridge(state.path, launchAgent, getAgentSession);
    const execution = await startWorkflow(state.path, filename, variables || {}, broadcast, launchAndWait);
    res.json({ execution });
  });

  router.get("/api/workflows/active", async (_req, res) => {
    res.json({ workflows: getActiveWorkflows() });
  });

  router.get("/api/workflows/history", async (_req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const { readdir: readdirFs, readFile: readFileFs } = await import("fs/promises");
    const { join: joinPath } = await import("path");
    const historyDir = joinPath(state.path, ".claude/oficina/workflows/_history");
    try {
      const files = await readdirFs(historyDir);
      const history = [];
      for (const f of files.slice(-20)) {
        const content = await readFileFs(joinPath(historyDir, f), "utf-8");
        history.push(JSON.parse(content));
      }
      res.json({ history });
    } catch {
      res.json({ history: [] });
    }
  });

  router.post("/api/workflows/gate/:executionId", async (req, res) => {
    const { executionId } = req.params;
    const { stepId, approved } = req.body;
    if (!stepId || typeof approved !== "boolean") { res.status(400).json({ error: "stepId and approved required" }); return; }
    const ok = resolveGate(executionId, stepId, approved);
    if (!ok) { res.status(404).json({ error: "No pending gate found" }); return; }
    res.json({ ok: true });
  });

  router.post("/api/workflows/:executionId/cancel", async (req, res) => {
    const ok = cancelWorkflow(req.params.executionId);
    if (!ok) { res.status(404).json({ error: "Workflow not found" }); return; }
    res.json({ ok: true });
  });

  // ─── Extended Git Routes ─────────────────────────────────

  router.get("/api/git/branches", async (_req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    try {
      const { execSync } = await import("child_process");
      const current = execSync("git branch --show-current", { cwd: state.path, encoding: "utf-8" }).trim();
      const all = execSync("git branch --format='%(refname:short)'", { cwd: state.path, encoding: "utf-8" })
        .trim().split("\n").filter(Boolean);
      const branches = all.map((name: string) => ({ name, current: name === current }));
      let stashes: { index: number; message: string }[] = [];
      try {
        const stashList = execSync("git stash list", { cwd: state.path, encoding: "utf-8" }).trim();
        if (stashList) {
          stashes = stashList.split("\n").map((line: string, i: number) => ({
            index: i,
            message: line.replace(/^stash@\{\d+\}:\s*/, ""),
          }));
        }
      } catch { /* no stashes */ }
      res.json({ current, branches, stashes });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  router.post("/api/git/branch", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const { name, action } = req.body;
    if (!/^[a-zA-Z0-9\-_./]+$/.test(name)) { res.status(400).json({ error: "Invalid branch name" }); return; }
    try {
      const { execFileSync } = await import("child_process");
      if (action === "create") execFileSync("git", ["checkout", "-b", name], { cwd: state.path, encoding: "utf-8" });
      else if (action === "delete") execFileSync("git", ["branch", "-d", name], { cwd: state.path, encoding: "utf-8" });
      else execFileSync("git", ["checkout", name], { cwd: state.path, encoding: "utf-8" });
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  router.post("/api/git/merge", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const { branch } = req.body;
    if (!/^[a-zA-Z0-9\-_./]+$/.test(branch)) { res.status(400).json({ error: "Invalid branch name" }); return; }
    try {
      const { execFileSync } = await import("child_process");
      const output = execFileSync("git", ["merge", branch], { cwd: state.path, encoding: "utf-8" });
      res.json({ ok: true, output });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  router.get("/api/git/log", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const limit = Number(req.query.limit) || 20;
    try {
      const { execSync } = await import("child_process");
      const log = execSync(
        `git log --oneline --format='{"hash":"%h","message":"%s","author":"%an","date":"%ci"}' -${limit}`,
        { cwd: state.path, encoding: "utf-8" },
      );
      const commits = log.trim().split("\n").filter(Boolean).map((line) => {
        try { return JSON.parse(line); } catch { return null; }
      }).filter(Boolean);
      res.json({ commits });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  router.get("/api/git/diff/:hash", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const { hash } = req.params;
    if (!/^[a-f0-9]{4,40}$/.test(hash)) { res.status(400).json({ error: "Invalid hash" }); return; }
    try {
      const { execFileSync } = await import("child_process");
      const raw = execFileSync("git", ["diff-tree", "-p", "--no-commit-id", hash], {
        cwd: state.path, encoding: "utf-8", maxBuffer: 1024 * 1024,
      });
      const files: Array<{filename: string; status: string; additions: number; deletions: number; hunks: Array<{header: string; lines: Array<{type: string; content: string}>}>}> = [];
      let currentFile: typeof files[0] | null = null;
      let currentHunk: typeof files[0]["hunks"][0] | null = null;
      for (const line of raw.split("\n")) {
        if (line.startsWith("diff --git")) {
          if (currentFile) files.push(currentFile);
          const match = line.match(/b\/(.+)$/);
          currentFile = { filename: match ? match[1] : "unknown", status: "M", additions: 0, deletions: 0, hunks: [] };
          currentHunk = null;
        } else if (line.startsWith("new file")) { if (currentFile) currentFile.status = "A"; }
        else if (line.startsWith("deleted file")) { if (currentFile) currentFile.status = "D"; }
        else if (line.startsWith("rename")) { if (currentFile) currentFile.status = "R"; }
        else if (line.startsWith("@@") && currentFile) { currentHunk = { header: line, lines: [] }; currentFile.hunks.push(currentHunk); }
        else if (currentHunk) {
          if (line.startsWith("+")) { currentHunk.lines.push({ type: "add", content: line.slice(1) }); if (currentFile) currentFile.additions++; }
          else if (line.startsWith("-")) { currentHunk.lines.push({ type: "del", content: line.slice(1) }); if (currentFile) currentFile.deletions++; }
          else if (line.startsWith(" ")) { currentHunk.lines.push({ type: "context", content: line.slice(1) }); }
        }
      }
      if (currentFile) files.push(currentFile);
      res.json({ hash, files });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ─── Pull Request Routes (gh CLI) ───────────────────────────

  router.get("/api/git/prs", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const prState = (req.query.state as string) || "open";
    const limit = Number(req.query.limit) || 20;
    if (!["open", "closed", "all"].includes(prState)) {
      res.status(400).json({ error: "state must be open, closed, or all" });
      return;
    }
    try {
      const { execFileSync } = await import("child_process");
      const fields = "number,title,author,state,createdAt,updatedAt,headRefName,baseRefName,isDraft,reviewDecision,statusCheckRollup,labels,additions,deletions,changedFiles";
      const raw = execFileSync("gh", ["pr", "list", "--json", fields, "--limit", String(limit), "--state", prState], {
        cwd: state.path, encoding: "utf-8", maxBuffer: 5 * 1024 * 1024,
      });
      const prs = JSON.parse(raw);
      res.json({ prs });
    } catch (err: any) {
      const msg = err.message || String(err);
      if (msg.includes("not found") || msg.includes("ENOENT")) {
        res.status(500).json({ error: "gh CLI not found. Install it from https://cli.github.com/" });
      } else if (msg.includes("auth") || msg.includes("login")) {
        res.status(401).json({ error: "gh CLI not authenticated. Run: gh auth login" });
      } else {
        res.status(500).json({ error: msg });
      }
    }
  });

  router.get("/api/git/prs/:number", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const prNumber = req.params.number;
    if (!/^\d+$/.test(prNumber)) { res.status(400).json({ error: "Invalid PR number" }); return; }
    try {
      const { execFileSync } = await import("child_process");
      const fields = "number,title,body,author,state,createdAt,updatedAt,headRefName,baseRefName,isDraft,reviewDecision,statusCheckRollup,labels,additions,deletions,changedFiles,reviews,comments,files";
      const raw = execFileSync("gh", ["pr", "view", prNumber, "--json", fields], {
        cwd: state.path, encoding: "utf-8", maxBuffer: 5 * 1024 * 1024,
      });
      const pr = JSON.parse(raw);
      res.json({ pr });
    } catch (err: any) {
      const msg = err.message || String(err);
      if (msg.includes("not found") || msg.includes("ENOENT")) {
        res.status(500).json({ error: "gh CLI not found. Install it from https://cli.github.com/" });
      } else if (msg.includes("Could not resolve")) {
        res.status(404).json({ error: `PR #${prNumber} not found` });
      } else {
        res.status(500).json({ error: msg });
      }
    }
  });

  router.get("/api/git/prs/:number/diff", async (req, res) => {
    const state = getState();
    if (!state) { res.status(400).json({ error: "No project connected" }); return; }
    const prNumber = req.params.number;
    if (!/^\d+$/.test(prNumber)) { res.status(400).json({ error: "Invalid PR number" }); return; }
    try {
      const { execFileSync } = await import("child_process");
      const raw = execFileSync("gh", ["pr", "diff", prNumber], {
        cwd: state.path, encoding: "utf-8", maxBuffer: 10 * 1024 * 1024,
      });
      const files: Array<{filename: string; status: string; additions: number; deletions: number; hunks: Array<{header: string; lines: Array<{type: string; content: string}>}>}> = [];
      let currentFile: typeof files[0] | null = null;
      let currentHunk: typeof files[0]["hunks"][0] | null = null;
      for (const line of raw.split("\n")) {
        if (line.startsWith("diff --git")) {
          if (currentFile) files.push(currentFile);
          const match = line.match(/b\/(.+)$/);
          currentFile = { filename: match ? match[1] : "unknown", status: "M", additions: 0, deletions: 0, hunks: [] };
          currentHunk = null;
        } else if (line.startsWith("new file")) { if (currentFile) currentFile.status = "A"; }
        else if (line.startsWith("deleted file")) { if (currentFile) currentFile.status = "D"; }
        else if (line.startsWith("rename")) { if (currentFile) currentFile.status = "R"; }
        else if (line.startsWith("@@") && currentFile) { currentHunk = { header: line, lines: [] }; currentFile.hunks.push(currentHunk); }
        else if (currentHunk) {
          if (line.startsWith("+")) { currentHunk.lines.push({ type: "add", content: line.slice(1) }); if (currentFile) currentFile.additions++; }
          else if (line.startsWith("-")) { currentHunk.lines.push({ type: "del", content: line.slice(1) }); if (currentFile) currentFile.deletions++; }
          else if (line.startsWith(" ")) { currentHunk.lines.push({ type: "context", content: line.slice(1) }); }
        }
      }
      if (currentFile) files.push(currentFile);
      res.json({ files });
    } catch (err: any) {
      const msg = err.message || String(err);
      if (msg.includes("not found") || msg.includes("ENOENT")) {
        res.status(500).json({ error: "gh CLI not found. Install it from https://cli.github.com/" });
      } else if (msg.includes("Could not resolve")) {
        res.status(404).json({ error: `PR #${prNumber} not found` });
      } else {
        res.status(500).json({ error: msg });
      }
    }
  });

  // ─── Asana Data Cache ──────────────────────
  router.get("/api/asana/data", async (_req, res) => {
    try {
      const { getAsanaDataCache } = await import("./mcp-tools.js");
      const data = getAsanaDataCache();
      res.json({ data });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ─── Activity Log Routes ────────────────────
  router.get("/api/activity", async (_req, res) => {
    try {
      const { readLog } = await import("./activity-log.js");
      const date = (typeof _req.query.date === "string") ? _req.query.date : undefined;
      const events = await readLog(date);
      res.json({ events });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  router.get("/api/activity/digest", async (_req, res) => {
    try {
      const { generateDigest } = await import("./activity-log.js");
      const hours = Number(_req.query.hours) || 8;
      const digest = await generateDigest(hours);
      res.json({ digest });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ─── Johnny Workspace Routes ────────────────
  router.get("/api/desk/summary", async (_req, res) => {
    try {
      const ws = await import("./johnny-workspace.js");
      const summary = await ws.getWorkspaceSummary();
      res.json({ summary });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  router.get("/api/desk/notes", async (_req, res) => {
    try {
      const ws = await import("./johnny-workspace.js");
      const space = (typeof _req.query.space === "string") ? _req.query.space as "ops" | "user" : undefined;
      const notes = await ws.getNotes({ space });
      res.json({ notes });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  router.get("/api/desk/reminders", async (_req, res) => {
    try {
      const ws = await import("./johnny-workspace.js");
      const reminders = await ws.getReminders({ activeOnly: _req.query.active === "true" });
      res.json({ reminders });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  router.get("/api/desk/decisions", async (_req, res) => {
    try {
      const ws = await import("./johnny-workspace.js");
      const decisions = await ws.getPendingDecisions();
      res.json({ decisions });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  router.get("/api/desk/lists", async (_req, res) => {
    try {
      const ws = await import("./johnny-workspace.js");
      const lists = await ws.getLists();
      res.json({ lists });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ─── Asana Dashboard Refresh (direct API, no agent) ─────
  router.post("/api/asana/refresh", async (_req, res) => {
    try {
      const { resolveAsanaToken, resolveAsanaUser } = await import("./agent-process.js");
      const token = resolveAsanaToken();
      if (!token) { res.status(500).json({ error: "No Asana token configured" }); return; }

      const user = await resolveAsanaUser();
      const headers = { Authorization: `Bearer ${token}` };
      const today = new Date().toISOString().slice(0, 10);

      // Get workspace
      const wsRes = await fetch("https://app.asana.com/api/1.0/workspaces", { headers });
      const workspaces = (await wsRes.json() as any).data || [];
      if (workspaces.length === 0) { res.status(404).json({ error: "No workspaces found" }); return; }
      const workspaceGid = workspaces[0].gid;

      // Search all incomplete tasks with full fields
      const searchRes = await fetch(`https://app.asana.com/api/1.0/workspaces/${workspaceGid}/tasks/search?completed=false&opt_fields=name,completed,assignee.name,assignee.gid,due_on,memberships.section.name,memberships.project.name`, { headers });
      const allTasks = (await searchRes.json() as any).data || [];

      // Build typed tasks with computed urgency
      const tasks = allTasks.map((t: any) => {
        const dueOn = t.due_on || null;
        let urgency: "overdue" | "this_week" | "on_time" | "no_date" = "no_date";
        if (dueOn) {
          if (dueOn < today) urgency = "overdue";
          else {
            const diff = (new Date(dueOn).getTime() - Date.now()) / 86400000;
            urgency = diff <= 7 ? "this_week" : "on_time";
          }
        }
        return {
          gid: t.gid,
          name: t.name || "Sin nombre",
          project: t.memberships?.[0]?.project?.name || "",
          section: t.memberships?.[0]?.section?.name || "",
          assignee: t.assignee?.name || "",
          assigneeGid: t.assignee?.gid || "",
          dueOn,
          urgency,
        };
      });

      // Filter user tasks if we know who they are
      const userTasks = user
        ? tasks.filter((t: any) => t.assigneeGid === user.gid)
        : tasks;

      // Build team summary
      const teamMap = new Map<string, { total: number; overdue: number }>();
      for (const t of tasks) {
        const name = t.assignee || "Sin asignar";
        const entry = teamMap.get(name) || { total: 0, overdue: 0 };
        entry.total++;
        if (t.urgency === "overdue") entry.overdue++;
        teamMap.set(name, entry);
      }
      const teamSummary = Array.from(teamMap.entries()).map(([name, stats]) => ({ name, ...stats }));

      const data = {
        user: user ? { name: user.name, gid: user.gid } : { name: "unknown", gid: "" },
        tasks: userTasks,
        teamSummary,
        updatedAt: Date.now(),
      };

      // Persist and broadcast
      const { getAsanaDataCache } = await import("./mcp-tools.js");
      // Update the cache in mcp-tools via the module
      const mcp = await import("./mcp-tools.js");
      (mcp as any).setAsanaDataCacheDirectly?.(data);
      // Fallback: write to disk directly
      const { existsSync: ex } = await import("fs");
      const { mkdir: mk, writeFile: wf } = await import("fs/promises");
      const { ASANA_CACHE_PATH: cachePath } = await import("./data-paths.js");
      const { join: jn } = await import("path");
      const cacheDir = jn(cachePath, "..");
      if (!ex(cacheDir)) await mk(cacheDir, { recursive: true });
      await wf(cachePath, JSON.stringify(data), "utf-8");

      broadcast({ type: "asana:data", payload: data } as any);

      res.json({ ok: true, taskCount: userTasks.length, teamCount: teamSummary.length });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ─── Asana Task Detail (direct API) ─────────
  router.get("/api/asana/task/:gid", async (req, res) => {
    try {
      const { resolveAsanaToken } = await import("./agent-process.js");
      const token = resolveAsanaToken();
      if (!token) { res.status(500).json({ error: "No Asana token configured" }); return; }

      const gid = req.params.gid;
      const headers = { Authorization: `Bearer ${token}` };
      const [taskRes, storiesRes, subtasksRes, attachmentsRes] = await Promise.all([
        fetch(`https://app.asana.com/api/1.0/tasks/${gid}?opt_fields=name,notes,assignee.name,due_on,memberships.section.name,memberships.project.name`, { headers }),
        fetch(`https://app.asana.com/api/1.0/tasks/${gid}/stories?opt_fields=text,created_by.name,created_at,type&limit=10`, { headers }),
        fetch(`https://app.asana.com/api/1.0/tasks/${gid}/subtasks?opt_fields=name,completed,assignee.name,due_on&limit=25`, { headers }),
        fetch(`https://app.asana.com/api/1.0/tasks/${gid}/attachments?opt_fields=name,download_url,view_url,resource_subtype,host`, { headers }),
      ]);

      if (!taskRes.ok) { res.status(taskRes.status).json({ error: "Asana API error" }); return; }

      const task = (await taskRes.json() as any).data;
      const stories = (await storiesRes.json() as any).data || [];
      const subtasksData = subtasksRes.ok ? ((await subtasksRes.json() as any).data || []) : [];
      const attachmentsData = attachmentsRes.ok ? ((await attachmentsRes.json() as any).data || []) : [];
      const comments = stories.filter((s: any) => s.type === "comment").slice(-5).map((s: any) => ({
        gid: s.gid, text: s.text, createdBy: s.created_by?.name || "unknown", createdAt: s.created_at,
      }));
      const subtasks = subtasksData.map((s: any) => ({
        gid: s.gid, name: s.name, assignee: s.assignee?.name || "", assigneeGid: s.assignee?.gid || "",
        dueOn: s.due_on, project: "", section: "", urgency: "no_date" as const,
      }));
      const imageExts = ["png", "jpg", "jpeg", "gif", "webp", "svg"];
      const attachments = attachmentsData.map((a: any) => {
        const ext = (a.name || "").split(".").pop()?.toLowerCase() || "";
        return {
          gid: a.gid,
          name: a.name || "attachment",
          downloadUrl: a.download_url || "",
          viewUrl: a.view_url || a.download_url || "",
          resourceType: a.resource_subtype || "",
          isImage: imageExts.includes(ext) || (a.resource_subtype || "").startsWith("image"),
        };
      });

      res.json({ gid, notes: task.notes || "", subtasks, comments, attachments, loadedAt: Date.now() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ─── Asana Write Actions (direct API) ───────

  // Helper to get token + headers
  async function asanaHeaders(): Promise<{ headers: Record<string, string>; token: string } | null> {
    const { resolveAsanaToken } = await import("./agent-process.js");
    const token = resolveAsanaToken();
    if (!token) return null;
    return { token, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } };
  }

  // Update task (complete, assignee, due date, name)
  router.patch("/api/asana/task/:gid", async (req, res) => {
    try {
      const auth = await asanaHeaders();
      if (!auth) { res.status(500).json({ error: "No Asana token" }); return; }
      const { completed, assignee, due_on, name } = req.body;
      const body: any = {};
      if (completed !== undefined) body.completed = completed;
      if (assignee !== undefined) body.assignee = assignee;
      if (due_on !== undefined) body.due_on = due_on;
      if (name !== undefined) body.name = name;
      const r = await fetch(`https://app.asana.com/api/1.0/tasks/${req.params.gid}`, {
        method: "PUT", headers: auth.headers, body: JSON.stringify({ data: body }),
      });
      if (!r.ok) { res.status(r.status).json({ error: "Asana API error", detail: await r.text() }); return; }
      const data = (await r.json() as any).data;
      res.json({ ok: true, task: { gid: data.gid, name: data.name, completed: data.completed } });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Add comment to task
  router.post("/api/asana/task/:gid/comment", async (req, res) => {
    try {
      const auth = await asanaHeaders();
      if (!auth) { res.status(500).json({ error: "No Asana token" }); return; }
      const { text } = req.body;
      if (!text) { res.status(400).json({ error: "text required" }); return; }
      const r = await fetch(`https://app.asana.com/api/1.0/tasks/${req.params.gid}/stories`, {
        method: "POST", headers: auth.headers, body: JSON.stringify({ data: { text } }),
      });
      if (!r.ok) { res.status(r.status).json({ error: "Asana API error" }); return; }
      const story = (await r.json() as any).data;
      res.json({ ok: true, comment: { gid: story.gid, text: story.text } });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Get project sections (for move-to-section dropdown)
  router.get("/api/asana/project/:gid/sections", async (req, res) => {
    try {
      const auth = await asanaHeaders();
      if (!auth) { res.status(500).json({ error: "No Asana token" }); return; }
      const r = await fetch(`https://app.asana.com/api/1.0/projects/${req.params.gid}/sections?opt_fields=name`, {
        headers: auth.headers,
      });
      if (!r.ok) { res.status(r.status).json({ error: "Asana API error" }); return; }
      const sections = (await r.json() as any).data || [];
      res.json({ sections });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Move task to section
  router.post("/api/asana/section/:sectionGid/addTask", async (req, res) => {
    try {
      const auth = await asanaHeaders();
      if (!auth) { res.status(500).json({ error: "No Asana token" }); return; }
      const { taskGid } = req.body;
      if (!taskGid) { res.status(400).json({ error: "taskGid required" }); return; }
      const r = await fetch(`https://app.asana.com/api/1.0/sections/${req.params.sectionGid}/addTask`, {
        method: "POST", headers: auth.headers, body: JSON.stringify({ data: { task: taskGid } }),
      });
      if (!r.ok) { res.status(r.status).json({ error: "Asana API error" }); return; }
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Get all projects (for context)
  router.get("/api/asana/projects", async (_req, res) => {
    try {
      const auth = await asanaHeaders();
      if (!auth) { res.status(500).json({ error: "No Asana token" }); return; }
      const wsRes = await fetch("https://app.asana.com/api/1.0/workspaces", { headers: auth.headers });
      const workspaces = (await wsRes.json() as any).data || [];
      if (workspaces.length === 0) { res.json({ projects: [] }); return; }
      const pRes = await fetch(`https://app.asana.com/api/1.0/workspaces/${workspaces[0].gid}/projects?opt_fields=name,archived&limit=100`, { headers: auth.headers });
      const projects = ((await pRes.json() as any).data || []).filter((p: any) => !p.archived);
      res.json({ projects });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  return router;
}

// Flexible agent matching — try exact ID, then partial match, then subagent_type
function findAgent(state: ReturnType<typeof getState>, agentId: string) {
  if (!state) return null;
  if (!agentId || agentId === "unknown") return null;

  // Exact match
  const exact = state.agents.get(agentId);
  if (exact) return exact;

  // Partial match (e.g., "test-runner" matches "test-runner")
  const lower = agentId.toLowerCase();
  for (const [id, agent] of state.agents) {
    if (id.toLowerCase() === lower) return agent;
    // Match by subagent_type (e.g., "general-purpose" won't match, but "test-runner" will)
    if (lower.includes(id.toLowerCase()) || id.toLowerCase().includes(lower)) return agent;
  }

  // Match by agent name (e.g., "El Corredor" or description keywords)
  for (const [_id, agent] of state.agents) {
    if (agent.name.toLowerCase().includes(lower)) return agent;
  }

  return null;
}
