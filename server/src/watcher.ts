import chokidar, { type FSWatcher } from "chokidar";
import { readFile } from "fs/promises";
import { basename, join } from "path";
import type { StatusFile } from "@oficina/shared";
import { scanProject, scanBuiltInAgents } from "./scanner.js";
import { getState, updateAgentState, updateAgentProgress, agentsFromMeta } from "./state.js";
import { broadcast } from "./ws.js";
import { hasActiveSession, getAgentSessions } from "./agent-process.js";

export function startWatcher(projectPath: string): FSWatcher {
  const patterns = [
    join(projectPath, "**/.agent-status/*.status.json"),
    join(projectPath, "**/*.status.json"),
    join(projectPath, ".claude", "agents", "*.md"),
    join(projectPath, ".mcp.json"),
  ];

  const watcher = chokidar.watch(patterns, {
    ignoreInitial: true,
    ignored: /node_modules/,
  });

  watcher.on("change", (path) => handleFileChange(path));
  watcher.on("add", (path) => handleFileChange(path));

  return watcher;
}

async function handleFileChange(filePath: string): Promise<void> {
  if (filePath.endsWith(".md") && filePath.includes(".claude/agents/")) {
    await handleAgentFileChange(filePath);
  } else if (filePath.endsWith(".mcp.json")) {
    await handleMcpConfigChange(filePath);
  } else {
    await handleStatusChange(filePath);
  }
}

async function handleAgentFileChange(filePath: string): Promise<void> {
  const state = getState();
  if (!state) return;

  // Determine which agent was modified from the filename (e.g., test-runner.md → test-runner)
  const changedAgentId = basename(filePath, ".md");

  try {
    const projectMetas = await scanProject(state.path);
    const builtInMetas = await scanBuiltInAgents();
    const metas = [...builtInMetas, ...projectMetas];
    const newAgents = agentsFromMeta(metas);

    for (const [id, agent] of newAgents) {
      if (!state.agents.has(id)) {
        // New agent discovered
        state.agents.set(id, agent);
        broadcast({ type: "agent:discovered", agent: { ...agent } });
      } else if (id === changedAgentId) {
        // Existing agent modified — update metadata
        const existing = state.agents.get(id)!;
        existing.name = agent.name;
        existing.role = agent.role;

        // Notify frontend — include whether there's an active session
        const isActive = hasActiveSession(id);
        broadcast({
          type: "agent:updated",
          agentId: id,
          agentName: agent.name,
          hasActiveSession: isActive,
        } as any);
        console.log(`[watcher] Agent "${id}" updated${isActive ? " (active session — needs relaunch)" : ""}`);
      }
    }
  } catch {
    // Ignore scan errors
  }
}

async function handleMcpConfigChange(filePath: string): Promise<void> {
  try {
    const content = await readFile(filePath, "utf-8");
    const config = JSON.parse(content);
    const serverNames = Object.keys(config.mcpServers || {});
    console.log(`[watcher] .mcp.json changed — servers: ${serverNames.join(", ")}`);

    // Check which agent sessions are active and need relaunch
    const activeSessions = getAgentSessions().filter((s) => s.status === "running");
    const activeIds = activeSessions.map((s) => s.id);

    broadcast({
      type: "mcp:config_changed",
      servers: serverNames,
      activeSessionIds: activeIds,
      message: `MCP config actualizado: ${serverNames.join(", ")}.${activeIds.length > 0 ? " Sesiones activas necesitan relanzar." : ""}`,
    } as any);
  } catch {
    // Ignore parse errors
  }
}

async function handleStatusChange(filePath: string): Promise<void> {
  try {
    const content = await readFile(filePath, "utf-8");
    const status: StatusFile = JSON.parse(content);

    const updated = updateAgentState(status.agentId, status.state);
    if (updated) {
      broadcast({
        type: "agent:state-change",
        agentId: status.agentId,
        state: status.state,
      });
    }

    if (status.progress) {
      updateAgentProgress(status.agentId, status.progress);
      broadcast({
        type: "agent:progress",
        agentId: status.agentId,
        progress: status.progress,
      });
    }
  } catch {
    // Ignore malformed status files
  }
}
