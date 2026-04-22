import { readdir, readFile, access, stat } from "fs/promises";
import { join, extname } from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { readOfficeConfig, readOfficeStatus } from "./office-config.js";
import type { AgentMeta } from "@oficina/shared";

const execFileAsync = promisify(execFile);

// ─── Project Health Scanner ──────────────────────────────

export interface ProjectHealth {
  projectName: string;
  date: string;
  summary: ProjectSummary;
  codeStats: CodeStats;
  gitStatus: GitOverview;
  agentActivity: AgentActivitySummary;
  recentActivity: ActivityItem[];
}

export interface ProjectSummary {
  totalFiles: number;
  totalLines: number;
  languages: { name: string; files: number; percentage: number }[];
  packageCount: number;
  hasTests: boolean;
  testCount: number;
}

export interface CodeStats {
  screens: number;
  components: number;
  tests: number;
  e2eTests: number;
  flowAnalyses: number;
  debugReports: number;
}

export interface GitOverview {
  branch: string;
  uncommittedChanges: number;
  todayCommits: number;
  recentCommits: { hash: string; message: string; date: string }[];
}

export interface AgentActivitySummary {
  totalAgents: number;
  activeToday: number;
  totalRunsToday: number;
  totalCostToday: number;
  agents: AgentHealth[];
}

export interface AgentRunDetail {
  timestamp: string;
  time: string;
  prompt: string;
  duration: number;
  cost: number;
  result: "success" | "error" | "cancelled";
  summary?: string;
}

export interface AgentHealth {
  id: string;
  name: string;
  role: string;
  state: string;
  todayRuns: number;
  totalCost: number;
  totalDuration: number;
  runs: AgentRunDetail[];
  lastActivity: string;
  lastAction?: string;
}

export interface ActivityItem {
  time: string;
  agent: string;
  action: string;
  result: "success" | "error" | "info";
}

// Keep old interfaces for backwards compat with floor-based views
export interface FloorHealth {
  id: string;
  label: string;
  agents: AgentHealth[];
  stats: FloorStat[];
}

export interface FloorStat {
  label: string;
  value: string;
  detail?: string;
  progress?: number;
}

export async function scanProjectHealth(
  projectPath: string,
  agents: AgentMeta[],
): Promise<ProjectHealth> {
  const config = await readOfficeConfig(projectPath);
  const status = await readOfficeStatus(projectPath);
  const today = new Date().toISOString().split("T")[0];

  // ─── Code Stats ───
  const [codeStats, summary] = await Promise.all([
    scanCodeStats(projectPath),
    scanProjectSummary(projectPath),
  ]);

  // ─── Git Overview ───
  const gitStatus = await scanGitOverview(projectPath);

  // ─── Agent Activity ───
  const agentHealthList: AgentHealth[] = [];
  let totalRunsToday = 0;
  let activeToday = 0;

  let totalCostToday = 0;

  for (const agent of agents) {
    const agentStatus = status?.agents[agent.id];
    const todayRuns = (status?.date === today ? agentStatus?.todayRuns : []) || [];
    const runCount = todayRuns.length;
    if (runCount > 0) activeToday++;
    totalRunsToday += runCount;

    const agentCost = todayRuns.reduce((sum, r) => sum + (r.cost || 0), 0);
    const agentDuration = todayRuns.reduce((sum, r) => sum + (r.duration || 0), 0);
    totalCostToday += agentCost;

    agentHealthList.push({
      id: agent.id,
      name: agent.name,
      role: agent.role || "",
      state: agentStatus?.state || "idle",
      todayRuns: runCount,
      totalCost: agentCost,
      totalDuration: agentDuration,
      runs: todayRuns.map((r) => ({
        timestamp: r.timestamp,
        time: new Date(r.timestamp).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" }),
        prompt: r.prompt,
        duration: r.duration || 0,
        cost: r.cost || 0,
        result: r.result,
        summary: r.summary,
      })),
      lastActivity: agentStatus?.lastActivity || "nunca",
      lastAction: runCount > 0
        ? todayRuns[todayRuns.length - 1].summary?.slice(0, 100)
        : undefined,
    });
  }

  // ─── Recent Activity ───
  const activity: ActivityItem[] = [];
  if (status?.date === today) {
    for (const [agentId, agentStatus] of Object.entries(status.agents)) {
      const meta = agents.find((a) => a.id === agentId);
      for (const run of agentStatus.todayRuns || []) {
        activity.push({
          time: new Date(run.timestamp).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" }),
          agent: meta?.name || agentId,
          action: run.prompt.slice(0, 80),
          result: run.result === "success" ? "success" : run.result === "error" ? "error" : "info",
        });
      }
    }
  }
  activity.sort((a, b) => b.time.localeCompare(a.time));

  return {
    projectName: config?.projectName || projectPath.split("/").pop() || "proyecto",
    date: today,
    summary,
    codeStats,
    gitStatus,
    agentActivity: {
      totalAgents: agents.length,
      activeToday,
      totalRunsToday,
      totalCostToday,
      agents: agentHealthList,
    },
    recentActivity: activity.slice(0, 20),
  };
}

// ─── Project Summary ─────────────────────────────────────

async function scanProjectSummary(projectPath: string): Promise<ProjectSummary> {
  const langMap = new Map<string, number>();
  let totalFiles = 0;
  let totalLines = 0;

  const EXT_NAMES: Record<string, string> = {
    ".ts": "TypeScript", ".tsx": "TypeScript (JSX)",
    ".js": "JavaScript", ".jsx": "JavaScript (JSX)",
    ".json": "JSON", ".css": "CSS", ".scss": "SCSS",
    ".md": "Markdown", ".py": "Python", ".rs": "Rust",
    ".go": "Go", ".swift": "Swift", ".kt": "Kotlin",
  };

  async function walk(dir: string, depth: number) {
    if (depth > 6 || totalFiles > 5000) return;
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (["node_modules", ".git", "dist", "build", ".next", "android", "ios", "Pods"].includes(entry.name)) continue;
        const fullPath = join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(fullPath, depth + 1);
        } else {
          const ext = extname(entry.name);
          if (EXT_NAMES[ext]) {
            totalFiles++;
            langMap.set(ext, (langMap.get(ext) || 0) + 1);
            try {
              const content = await readFile(fullPath, "utf-8");
              totalLines += content.split("\n").length;
            } catch { /* skip binary */ }
          }
        }
      }
    } catch {}
  }

  await walk(projectPath, 0);

  const languages = Array.from(langMap.entries())
    .map(([ext, files]) => ({
      name: EXT_NAMES[ext] || ext,
      files,
      percentage: totalFiles > 0 ? Math.round((files / totalFiles) * 100) : 0,
    }))
    .sort((a, b) => b.files - a.files)
    .slice(0, 6);

  // Count packages
  let packageCount = 0;
  try {
    const pkg = JSON.parse(await readFile(join(projectPath, "package.json"), "utf-8"));
    packageCount = Object.keys(pkg.dependencies || {}).length + Object.keys(pkg.devDependencies || {}).length;
  } catch {}

  const testCount = await countFiles(projectPath, [".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx", ".e2e.ts"]);

  return {
    totalFiles,
    totalLines,
    languages,
    packageCount,
    hasTests: testCount.total > 0,
    testCount: testCount.total,
  };
}

// ─── Code Stats ──────────────────────────────────────────

async function scanCodeStats(projectPath: string): Promise<CodeStats> {
  const [tests, e2e, screens, flowAnalyses, debugReports] = await Promise.all([
    countFiles(projectPath, [".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx"]),
    countFiles(projectPath, [".e2e.ts", ".e2e.tsx"]),
    countFiles(projectPath, ["Screen.tsx", "screen.tsx"]),
    countFiles(projectPath, [".flow.analysis.md"]),
    countFiles(projectPath, [".debug-report.md"]),
  ]);

  const components = await countDirs(join(projectPath, "src", "components"));

  return {
    screens: screens.total,
    components,
    tests: tests.total,
    e2eTests: e2e.total,
    flowAnalyses: flowAnalyses.total,
    debugReports: debugReports.total,
  };
}

// ─── Git Overview ────────────────────────────────────────

async function scanGitOverview(projectPath: string): Promise<GitOverview> {
  const result: GitOverview = {
    branch: "",
    uncommittedChanges: 0,
    todayCommits: 0,
    recentCommits: [],
  };

  try {
    // Current branch
    const { stdout: branch } = await execFileAsync("git", ["branch", "--show-current"], { cwd: projectPath });
    result.branch = branch.trim();

    // Uncommitted changes
    const { stdout: status } = await execFileAsync("git", ["status", "--porcelain"], { cwd: projectPath });
    result.uncommittedChanges = status.split("\n").filter((l) => l.trim()).length;

    // Today's commits
    const today = new Date().toISOString().split("T")[0];
    const { stdout: todayLog } = await execFileAsync("git", [
      "log", "--oneline", `--since=${today}T00:00:00`, "--format=%H"
    ], { cwd: projectPath });
    result.todayCommits = todayLog.split("\n").filter((l) => l.trim()).length;

    // Recent commits (last 5)
    const { stdout: log } = await execFileAsync("git", [
      "log", "-5", "--format=%h||%s||%ai"
    ], { cwd: projectPath });
    result.recentCommits = log.split("\n").filter((l) => l.trim()).map((line) => {
      const [hash, message, date] = line.split("||");
      return { hash, message, date };
    });
  } catch {
    // Not a git repo or git not available
  }

  return result;
}

// ─── Helpers ─────────────────────────────────────────────

async function countFiles(
  dir: string,
  extensions: string[],
): Promise<{ total: number; byExt: Record<string, number> }> {
  const byExt: Record<string, number> = {};
  let total = 0;

  async function walk(d: string) {
    try {
      const entries = await readdir(d, { withFileTypes: true });
      for (const entry of entries) {
        if (["node_modules", ".git", "dist", "build"].includes(entry.name)) continue;
        const fullPath = join(d, entry.name);
        if (entry.isDirectory()) {
          await walk(fullPath);
        } else {
          for (const ext of extensions) {
            if (entry.name.endsWith(ext)) {
              total++;
              byExt[ext] = (byExt[ext] || 0) + 1;
              break;
            }
          }
        }
      }
    } catch {}
  }

  await walk(dir);
  return { total, byExt };
}

async function countDirs(dir: string): Promise<number> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).length;
  } catch {
    return 0;
  }
}
