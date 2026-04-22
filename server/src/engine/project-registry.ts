import { getProject, getAllProjects } from "../state.js";
import { readOfficeStatus } from "../office-config.js";

export interface ProjectSummary {
  path: string;
  name: string;
  agentCount: number;
  activeAgents: number;
  workingAgents: string[];
  lastActivity?: string;
  todayCost: number;
  todayRuns: number;
}

export async function getProjectSummary(projectPath: string): Promise<ProjectSummary | null> {
  const project = getProject(projectPath);
  if (!project) return null;
  const agents = Array.from(project.agents.values());
  const working = agents.filter((a) => a.state === "working");
  let todayCost = 0, todayRuns = 0, lastActivity: string | undefined;
  try {
    const status = await readOfficeStatus(projectPath);
    if (status) {
      for (const agent of Object.values(status.agents)) {
        todayCost += agent.todayRuns.reduce((s, r) => s + (r.cost || 0), 0);
        todayRuns += agent.todayRuns.length;
        if (!lastActivity || agent.lastActivity > lastActivity) lastActivity = agent.lastActivity;
      }
    }
  } catch {}
  return {
    path: project.path,
    name: project.name,
    agentCount: agents.length,
    activeAgents: working.length,
    workingAgents: working.map((a) => a.name),
    lastActivity,
    todayCost,
    todayRuns,
  };
}

export async function getAllProjectSummaries(): Promise<ProjectSummary[]> {
  const summaries: ProjectSummary[] = [];
  for (const p of getAllProjects()) {
    const s = await getProjectSummary(p.path);
    if (s) summaries.push(s);
  }
  return summaries;
}
