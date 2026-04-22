import type { Agent, AgentMeta, AgentState, Progress } from "@oficina/shared";
import type { FSWatcher } from "chokidar";

export interface ProjectState {
  path: string;
  name: string;
  agents: Map<string, Agent>;
  watcher: FSWatcher | null;
}

// ─── Multi-project Map ────────────────────────────────────

const projects = new Map<string, ProjectState>();

export function getProject(projectPath: string): ProjectState | null {
  return projects.get(projectPath) ?? null;
}

export function setProject(state: ProjectState): void {
  projects.set(state.path, state);
}

export function removeProject(projectPath: string): void {
  const project = projects.get(projectPath);
  if (project?.watcher) {
    project.watcher.close();
  }
  projects.delete(projectPath);
}

export function getAllProjects(): ProjectState[] {
  return Array.from(projects.values());
}

export function updateProjectAgentState(
  projectPath: string,
  agentId: string,
  state: AgentState,
): boolean {
  const project = projects.get(projectPath);
  if (!project) return false;
  const agent = project.agents.get(agentId);
  if (!agent) return false;
  agent.state = state;
  return true;
}

export function updateProjectAgentProgress(
  projectPath: string,
  agentId: string,
  progress: Progress,
): boolean {
  const project = projects.get(projectPath);
  if (!project) return false;
  const agent = project.agents.get(agentId);
  if (!agent) return false;
  agent.progress = progress;
  return true;
}

// ─── Backward-compatible legacy API ──────────────────────
// Uses the most recently set project as default

let defaultProjectPath: string | null = null;

export function getState(): ProjectState | null {
  if (!defaultProjectPath) return null;
  return projects.get(defaultProjectPath) ?? null;
}

export function setState(state: ProjectState): void {
  defaultProjectPath = state.path;
  setProject(state);
}

export function clearState(): void {
  if (defaultProjectPath) {
    removeProject(defaultProjectPath);
    defaultProjectPath = null;
  }
}

export function updateAgentState(
  agentId: string,
  state: AgentState,
): boolean {
  if (!defaultProjectPath) return false;
  return updateProjectAgentState(defaultProjectPath, agentId, state);
}

export function updateAgentProgress(
  agentId: string,
  progress: Progress,
): boolean {
  if (!defaultProjectPath) return false;
  return updateProjectAgentProgress(defaultProjectPath, agentId, progress);
}

export function agentsFromMeta(metas: AgentMeta[]): Map<string, Agent> {
  const map = new Map<string, Agent>();
  for (const meta of metas) {
    map.set(meta.id, {
      ...meta,
      state: "idle",
      progress: undefined,
    });
  }
  return map;
}
