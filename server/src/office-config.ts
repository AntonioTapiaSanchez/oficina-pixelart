import { readFile, writeFile, mkdir, access } from "fs/promises";
import { join } from "path";
import type { AgentMeta, AgentState } from "@oficina/shared";
import { analyzeAgent, type AgentProfile } from "./agent-analyzer.js";
import { initWorkspace, syncWorkspaceFromAgent } from "./workspace-manager.js";

const OFFICE_DIR = ".claude/oficina";
const CONFIG_FILE = "config.json";
const STATUS_FILE = "status.json";

// Write lock to prevent concurrent read-modify-write corruption
const writeLocks = new Map<string, Promise<void>>();

async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = writeLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn); // run even if previous errored
  writeLocks.set(key, next.then(() => {}, () => {}));
  return next;
}

// ─── Types ───────────────────────────────────────────────

export interface FloorConfig {
  id: string;
  label: string;
  color: string;
  agents: string[];
}

export interface OfficeConfig {
  projectName: string;
  createdAt: string;
  updatedAt: string;
  floors: FloorConfig[];
  agentProfiles: Record<string, AgentProfile>;
}

export interface RunRecord {
  timestamp: string;
  prompt: string;
  duration: number;
  cost: number;
  result: "success" | "error" | "cancelled";
  summary?: string;
}

export interface AgentStatus {
  agentId: string;
  state: AgentState;
  lastActivity: string;
  lastPrompt?: string;
  totalRuns: number;
  totalCost: number;
  lastDuration?: number;
  todayRuns: RunRecord[];
}

export interface OfficeStatus {
  updatedAt: string;
  date: string; // YYYY-MM-DD — resets daily
  agents: Record<string, AgentStatus>;
}

// ─── Read/Write ──────────────────────────────────────────

function officePath(projectPath: string): string {
  return join(projectPath, OFFICE_DIR);
}

async function ensureDir(projectPath: string): Promise<void> {
  const dir = officePath(projectPath);
  try {
    await access(dir);
  } catch {
    await mkdir(dir, { recursive: true });
  }
}

export async function readOfficeConfig(projectPath: string): Promise<OfficeConfig | null> {
  try {
    const content = await readFile(join(officePath(projectPath), CONFIG_FILE), "utf-8");
    return JSON.parse(content);
  } catch {
    return null;
  }
}

export async function writeOfficeConfig(projectPath: string, config: OfficeConfig): Promise<void> {
  await ensureDir(projectPath);
  config.updatedAt = new Date().toISOString();
  await writeFile(join(officePath(projectPath), CONFIG_FILE), JSON.stringify(config, null, 2));
}

export async function readOfficeStatus(projectPath: string): Promise<OfficeStatus | null> {
  try {
    const content = await readFile(join(officePath(projectPath), STATUS_FILE), "utf-8");
    return JSON.parse(content);
  } catch {
    return null;
  }
}

export async function writeOfficeStatus(projectPath: string, status: OfficeStatus): Promise<void> {
  await ensureDir(projectPath);
  status.updatedAt = new Date().toISOString();
  await writeFile(join(officePath(projectPath), STATUS_FILE), JSON.stringify(status, null, 2));
}

// ─── Initialize config for a new project ─────────────────

export async function initOfficeForProject(
  projectPath: string,
  projectName: string,
  agents: AgentMeta[],
): Promise<OfficeConfig> {
  // Check if config already exists
  let config = await readOfficeConfig(projectPath);

  if (config) {
    // Always rebuild floors from current agents to fix misclassifications
    const rebuilt = buildDefaultFloors(agents);
    const oldFloorIds = config.floors.map((f) => `${f.label}:${f.agents.sort().join(",")}`).join("|");
    const newFloorIds = rebuilt.map((f) => `${f.label}:${f.agents.sort().join(",")}`).join("|");
    if (oldFloorIds !== newFloorIds) {
      config.floors = rebuilt;
      await writeOfficeConfig(projectPath, config);
    }

    // Update: add any new agents not in config
    const existingAgentIds = new Set(config.floors.flatMap((f) => f.agents));
    const newAgents = agents.filter((a) => !existingAgentIds.has(a.id));

    if (newAgents.length > 0) {
      // Add new agents to the lobby floor
      const lobby = config.floors.find((f) => f.id === "PB");
      if (lobby) {
        lobby.agents.push(...newAgents.map((a) => a.id));
      }

      // Analyze new agents
      for (const a of newAgents) {
        if (!a.builtIn && !config.agentProfiles[a.id]) {
          config.agentProfiles[a.id] = await analyzeAgent(projectPath, a.id);
        }
      }

      config.updatedAt = new Date().toISOString();
      await writeOfficeConfig(projectPath, config);
    }

    // Initialize + sync workspaces for each agent (custom sections from .md)
    for (const agent of agents) {
      if (!agent.builtIn) {
        await initWorkspace(projectPath, agent.id);
        try {
          const mdContent = await readFile(join(projectPath, ".claude", "agents", `${agent.id}.md`), "utf-8");
          await syncWorkspaceFromAgent(projectPath, agent.id, mdContent);
        } catch { /* agent .md may not exist */ }
      }
    }

    return config;
  }

  // Create new config — auto-assign agents to floors based on count
  const floors = buildDefaultFloors(agents);

  // Analyze all agents
  const agentProfiles: Record<string, AgentProfile> = {};
  for (const a of agents) {
    if (!a.builtIn) {
      agentProfiles[a.id] = await analyzeAgent(projectPath, a.id);
    }
  }

  config = {
    projectName,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    floors,
    agentProfiles,
  };

  await writeOfficeConfig(projectPath, config);

  // Initialize status
  const status: OfficeStatus = {
    updatedAt: new Date().toISOString(),
    date: new Date().toISOString().split("T")[0],
    agents: {},
  };
  for (const a of agents) {
    status.agents[a.id] = {
      agentId: a.id,
      state: "idle",
      lastActivity: new Date().toISOString(),
      totalRuns: 0,
      totalCost: 0,
      todayRuns: [],
    };
  }
  await writeOfficeStatus(projectPath, status);

  // Initialize memory directory structure
  const { initMemory } = await import("./engine/index.js");
  await initMemory(projectPath);

  // Initialize + sync workspaces for each agent (custom sections from .md)
  for (const agent of agents) {
    if (!agent.builtIn) {
      await initWorkspace(projectPath, agent.id);
      try {
        const mdContent = await readFile(join(projectPath, ".claude", "agents", `${agent.id}.md`), "utf-8");
        await syncWorkspaceFromAgent(projectPath, agent.id, mdContent);
      } catch { /* agent .md may not exist */ }
    }
  }

  return config;
}

// ─── Update agent status ─────────────────────────────────

export async function updateAgentStatus(
  projectPath: string,
  agentId: string,
  update: Partial<AgentStatus>,
): Promise<void> {
  await withLock(`status:${projectPath}`, async () => {
    const status: OfficeStatus = await readOfficeStatus(projectPath) || {
      updatedAt: new Date().toISOString(),
      date: new Date().toISOString().split("T")[0],
      agents: {},
    };

    const current: AgentStatus = status.agents[agentId] || {
      agentId,
      state: "idle" as const,
      lastActivity: new Date().toISOString(),
      totalRuns: 0,
      totalCost: 0,
      todayRuns: [],
    };

    status.agents[agentId] = {
      ...current,
      ...update,
      lastActivity: new Date().toISOString(),
    };

    await writeOfficeStatus(projectPath, status);
  });
}

// ─── Helpers ─────────────────────────────────────────────

function buildDefaultFloors(agents: AgentMeta[]): FloorConfig[] {
  // Group agents by category first, then assign floors
  const groups = new Map<string, AgentMeta[]>();
  for (const agent of agents) {
    const label = guessFloorLabel([agent]);
    const existing = groups.get(label) || [];
    existing.push(agent);
    groups.set(label, existing);
  }

  // Build floors from groups (one floor per category)
  const floors: FloorConfig[] = [];
  let floorNum = groups.size;
  for (const [label, groupAgents] of groups) {
    floors.push({
      id: `${floorNum}F`,
      label,
      color: FLOOR_COLORS[floors.length % FLOOR_COLORS.length],
      agents: groupAgents.map((a) => a.id),
    });
    floorNum--;
  }

  // Add lobby
  floors.push({
    id: "PB",
    label: "LOBBY",
    color: "#2a2a35",
    agents: [],
  });

  return floors;
}

function guessFloorLabel(agents: AgentMeta[]): string {
  // Classify based on agent id only — role descriptions can contain misleading keywords
  const ids = agents.map((a) => a.id.toLowerCase()).join(" ");
  if (ids.includes("debug") || ids.includes("sentry") || ids.includes("error")) return "DEBUGGING";
  if (ids.includes("test") || ids.includes("runner") || ids.includes("spec")) return "TESTING";
  if (ids.includes("creat") || ids.includes("refactor") || ids.includes("build")) return "DESARROLLO";
  if (ids.includes("analy") || ids.includes("flow") || ids.includes("doc")) return "ANALISIS";

  // Fallback: check role description
  const roles = agents.map((a) => a.role.toLowerCase()).join(" ");
  if (roles.includes("debug") || roles.includes("error")) return "DEBUGGING";
  if (roles.includes("test") || roles.includes("runner")) return "TESTING";
  if (roles.includes("creat") || roles.includes("refactor") || roles.includes("build")) return "DESARROLLO";
  if (roles.includes("analy") || roles.includes("doc")) return "ANALISIS";
  return "OFICINA";
}


// ─── Record a completed run ──────────────────────────────

export async function recordAgentRun(
  projectPath: string,
  agentId: string,
  run: RunRecord,
): Promise<void> {
  await withLock(`status:${projectPath}`, async () => {
    const status = await getOrCreateStatus(projectPath);
    const today = new Date().toISOString().split("T")[0];

    // Reset daily if date changed
    if (status.date !== today) {
      for (const a of Object.values(status.agents)) {
        a.todayRuns = [];
      }
      status.date = today;
    }

    if (!status.agents[agentId]) {
      status.agents[agentId] = {
        agentId,
        state: "idle",
        lastActivity: new Date().toISOString(),
        totalRuns: 0,
        totalCost: 0,
        todayRuns: [],
      };
    }

    const agent = status.agents[agentId];
    agent.totalRuns++;
    agent.totalCost += run.cost || 0;
    agent.lastDuration = run.duration;
    agent.lastPrompt = run.prompt;
    agent.lastActivity = new Date().toISOString();
    agent.todayRuns.push(run);

    await writeOfficeStatus(projectPath, status);
  });
}

// ─── Get daily report ────────────────────────────────────

export async function getDailyReport(projectPath: string): Promise<{
  date: string;
  totalRuns: number;
  totalCost: number;
  totalDuration: number;
  agents: Array<{
    agentId: string;
    runs: number;
    cost: number;
    successes: number;
    errors: number;
    avgDuration: number;
    lastPrompt?: string;
  }>;
}> {
  const status = await getOrCreateStatus(projectPath);
  const today = new Date().toISOString().split("T")[0];

  let totalRuns = 0;
  let totalCost = 0;
  let totalDuration = 0;
  const agentReports = [];

  for (const [id, agent] of Object.entries(status.agents)) {
    const todayRuns = status.date === today ? agent.todayRuns : [];
    const runs = todayRuns.length;
    const cost = todayRuns.reduce((s, r) => s + (r.cost || 0), 0);
    const duration = todayRuns.reduce((s, r) => s + (r.duration || 0), 0);
    const successes = todayRuns.filter((r) => r.result === "success").length;
    const errors = todayRuns.filter((r) => r.result === "error").length;

    totalRuns += runs;
    totalCost += cost;
    totalDuration += duration;

    if (runs > 0 || agent.totalRuns > 0) {
      agentReports.push({
        agentId: id,
        runs,
        cost,
        successes,
        errors,
        avgDuration: runs > 0 ? duration / runs : 0,
        lastPrompt: agent.lastPrompt,
      });
    }
  }

  return { date: today, totalRuns, totalCost, totalDuration, agents: agentReports };
}

export async function getAgentReport(projectPath: string, agentId: string): Promise<{
  agentId: string;
  totalRuns: number;
  totalCost: number;
  todayRuns: RunRecord[];
  state: AgentState;
  lastActivity: string;
} | null> {
  const status = await getOrCreateStatus(projectPath);
  const agent = status.agents[agentId];
  if (!agent) return null;

  const today = new Date().toISOString().split("T")[0];
  return {
    agentId: agent.agentId,
    totalRuns: agent.totalRuns,
    totalCost: agent.totalCost,
    todayRuns: status.date === today ? agent.todayRuns : [],
    state: agent.state,
    lastActivity: agent.lastActivity,
  };
}

async function getOrCreateStatus(projectPath: string): Promise<OfficeStatus> {
  const status = await readOfficeStatus(projectPath);
  if (status) return status;
  return {
    updatedAt: new Date().toISOString(),
    date: new Date().toISOString().split("T")[0],
    agents: {},
  };
}

const FLOOR_COLORS = ["#3d2040", "#1d3040", "#2d3020", "#20303d", "#3d3020", "#203d30"];
