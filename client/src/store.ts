import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Agent, AgentState, Progress, AgentMeta, ActivityEvent, AgentPersonality } from "@oficina/shared";
import type { ThemeId } from "./styles/themeStyles";
import type { MemoryFile, LearningProposal } from "@oficina/shared";
import type { WorkflowSummary, WorkflowExecution } from "@oficina/shared";
import type { GitHubUser } from "@oficina/shared";
import type { VoiceConfig } from "@oficina/shared";
import type { ApiCollection, ApiEnvironment, ApiTab, SavedSnapshot } from "@oficina/shared";
import type { AsanaData, AsanaTaskDetail, DailyLogEntry } from "@oficina/shared";
import { getPersonality } from "@oficina/shared";

const MAX_ACTIVITY = 50;
const MAX_AGENT_MESSAGES = 200;

// ─── Agent Process Types ─────────────────────────────────

export interface AgentMessage {
  role: "user" | "assistant" | "system" | "tool" | "permission";
  content: string;
  timestamp: number;
  toolName?: string;
}

export interface AgentTask {
  id: string;
  description: string;
  status: "pending" | "in_progress" | "completed" | "failed";
  lastTool?: string;
  summary?: string;
}

export interface FileCheckpoint {
  userMessageId: string;
  timestamp: number;
  files: string[];
}

export interface AgentProcess {
  id: string;
  agentType: string;
  prompt: string;
  status: string;
  messages: AgentMessage[];
  toolsUsed: string[];
  tokenCount: number;
  currentCost: number;
  filesModified: string[];
  filesRead: string[];
  tasks: AgentTask[];
  promptSuggestions: string[];
  model: string | null;
  isCompacted: boolean;
  checkpoints: FileCheckpoint[];
  availableModels: Array<{value: string; displayName: string}>;
  needsRelaunch: boolean;
}

export type SidebarSection = 'proyecto' | 'git' | 'monitor' | 'workflows' | 'api' | 'terminal' | 'asana' | 'reunion';

// ─── Companion (local agent, Gemma 4 via LM Studio) ─────

export interface CompanionToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface CompanionMessage {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  reasoning?: string;
  toolCalls?: CompanionToolCall[];
  toolCallId?: string;
  toolName?: string;
  attachments?: CompanionAttachment[];
  timestamp: string;
  /** Author badge: "companion" (Qwen local, default), "gerente" (relayed
   *  Claude reply via escalation), "system" (synthetic notices). */
  source?: "companion" | "gerente" | "system";
}

export interface MeetingSegment {
  id: string;
  source: "user" | "others" | "companion" | "agent" | "gerente";
  text: string;
  timestamp: string;
  /** Populated only for source="agent" — the badge renders the agent name. */
  agentType?: string;
  agentName?: string;
}

export interface MeetingMemory {
  summary: string;
  actionItems: string[];
  openQuestions: string[];
  updatedAt: string | null;
}

export interface MeetingDispatch {
  sessionId: string;
  agentType: string;
  agentName: string;
  prompt: string;
  status: "starting" | "processing" | "done" | "error" | "cancelled";
  startedAt: string;
  endedAt?: string;
  summary?: string;
}

export interface CompanionAttachment {
  kind: "image" | "text";
  name: string;
  data: string;
}

export interface TerminalLine {
  text: string;
  type: 'stdout' | 'stderr' | 'command' | 'system';
}

export interface TerminalTab {
  id: string;
  name: string;
  createdBy: string;
  alive: boolean;
}

export interface BuildingGroup {
  id: string;
  name: string;
  slotIndex: number;
  agentIds: string[];
  accentColor: number;
}

// ─── Store Interface ─────────────────────────────────────

interface OfficeStore {
  projectPath: string | null;
  projectName: string | null;
  agents: Record<string, Agent>;
  personalities: Record<string, AgentPersonality>;
  selectedAgentId: string | null;
  activity: ActivityEvent[];

  // Agent processes
  agentProcesses: Record<string, AgentProcess>;

  setProject: (name: string, path: string, agents: AgentMeta[], extra?: { directorConfig?: { characterKey: string; displayName: string; title: string }; agentPersonalities?: Record<string, AgentPersonality> }) => void;
  reconnect: () => Promise<void>;
  disconnect: () => void;
  updateAgentState: (agentId: string, state: AgentState) => void;
  updateAgentProgress: (agentId: string, progress: Progress) => void;
  addAgent: (agent: AgentMeta) => void;
  addActivity: (event: ActivityEvent) => void;
  selectAgent: (id: string | null) => void;
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  showCity: boolean;
  toggleCity: () => void;
  currentScene: 'city' | 'interior';
  currentBuildingId: string | null;
  buildingGroups: BuildingGroup[];
  enterBuilding: (buildingId: string) => void;
  exitToCity: () => void;
  setBuildingGroups: (groups: BuildingGroup[]) => void;

  // Hidden projects
  hiddenProjects: string[];
  hideProject: (path: string) => void;
  unhideProject: (path: string) => void;

  // Recent projects (persisted for quick access)
  recentProjects: Array<{ name: string; path: string }>;
  removeRecentProject: (path: string) => void;

  // Chat messages (main chat)
  chatMessages: AgentMessage[];
  chatDraft: string | null;
  appendChatMessage: (msg: AgentMessage) => void;
  appendToLastChatAssistant: (text: string) => void;
  clearChat: () => void;
  setChatDraft: (text: string | null) => void;

  // CLI state (managed by ws-client.ts)
  cliStreaming: boolean;
  cliTasks: AgentTask[];
  cliPromptSuggestions: string[];
  cliIsCompacted: boolean;
  cliAvailableModels: Array<{value: string; displayName: string}>;
  cliCurrentModel: string | null;
  cliCheckpoints: Array<{userMessageId: string; timestamp: number}>;
  cliNeedsRestart: boolean;
  setCliStreaming: (v: boolean) => void;
  addCliTask: (task: AgentTask) => void;
  updateCliTask: (taskId: string, update: Partial<AgentTask>) => void;
  setCliPromptSuggestions: (suggestions: string[]) => void;
  setCliCompacted: () => void;
  setCliAvailableModels: (models: Array<{value: string; displayName: string}>) => void;
  setCliCurrentModel: (model: string | null) => void;
  addCliCheckpoint: (checkpoint: {userMessageId: string; timestamp: number}) => void;
  setCliNeedsRestart: (v: boolean) => void;
  resetCliState: () => void;

  // Companion (local Gemma 4 agent, runs in parallel with gerente)
  companionOpen: boolean;
  companionMessages: CompanionMessage[];
  companionBusy: boolean;
  companionThinking: boolean;
  /** Human-readable live status surfaced to the UI — e.g. "Analizando",
   *  "Ejecutando addNote", "Esperando al gerente". Set by WS events as
   *  the turn progresses, cleared on companion:done. Drives the ghost
   *  segment the meeting transcript shows while processing. */
  companionActivity: string | null;
  companionLmStudioAvailable: boolean;
  /** Id of the local companion model (e.g. "qwen3-30b-a3b-instruct-2507-mlx").
   *  Sourced from the server — null until /api/companion/status responds. */
  companionModelId: string | null;
  /** True when the model is present in LM Studio's /v1/models. Drives the
   *  "listo / cargando" indicator in the companion chat header. */
  companionModelLoaded: boolean;
  companionMeetingMode: boolean;
  companionMeetingSegments: MeetingSegment[];
  companionMeetingMemory: MeetingMemory;
  companionMeetingDispatches: MeetingDispatch[];
  /** Set when the current meeting was opened as a continuation of a past
   *  one. Drives the banner in MeetingWorkspace. Cleared on stop. */
  companionMeetingResumedFrom: { id: string; title: string } | null;
  /** Stable id of the active meeting — used by the attach-file button to
   *  POST uploads to the right directory. Set on meeting-started, cleared
   *  on meeting-stopped. */
  companionMeetingId: string | null;
  companionSpeakOutput: boolean;
  toggleCompanion: () => void;
  setCompanionOpen: (open: boolean) => void;
  appendCompanionMessage: (msg: CompanionMessage) => void;
  replaceCompanionMessages: (msgs: CompanionMessage[]) => void;
  clearCompanionMessages: () => void;
  setCompanionBusy: (busy: boolean) => void;
  setCompanionThinking: (v: boolean) => void;
  setCompanionActivity: (v: string | null) => void;
  setCompanionLmStudioAvailable: (v: boolean) => void;
  setCompanionModelStatus: (status: { modelId: string | null; modelLoaded: boolean }) => void;
  setCompanionMeetingMode: (v: boolean) => void;
  appendMeetingSegment: (segment: MeetingSegment) => void;
  clearMeetingSegments: () => void;
  setCompanionMeetingMemory: (memory: MeetingMemory) => void;
  upsertMeetingDispatch: (dispatch: MeetingDispatch) => void;
  setCompanionMeetingDispatches: (dispatches: MeetingDispatch[]) => void;
  setCompanionMeetingResumedFrom: (v: { id: string; title: string } | null) => void;
  setCompanionMeetingId: (id: string | null) => void;
  setCompanionSpeakOutput: (v: boolean) => void;

  // Memory
  memoryFiles: MemoryFile[];
  pendingLearnings: LearningProposal[];
  setMemoryFiles: (files: MemoryFile[]) => void;
  setPendingLearnings: (pending: LearningProposal[]) => void;
  addPendingLearnings: (proposals: LearningProposal[], agentName: string) => void;
  removePendingLearning: (id: string) => void;

  // Connected projects (multi-project dashboard)
  connectedProjects: Array<{
    path: string; name: string; agentCount: number; activeAgents: number;
    workingAgents: string[]; todayCost: number; todayRuns: number;
  }>;
  setConnectedProjects: (projects: any[]) => void;

  // Workflow state
  availableWorkflows: WorkflowSummary[];
  activeWorkflows: WorkflowExecution[];
  workflowHistory: WorkflowExecution[];
  setAvailableWorkflows: (wfs: WorkflowSummary[]) => void;
  setActiveWorkflows: (wfs: WorkflowExecution[]) => void;
  setWorkflowHistory: (history: WorkflowExecution[]) => void;

  // Git/GitHub state
  githubUser: GitHubUser | null;
  githubAccounts: { username: string; label: string; avatarUrl: string }[];
  selectedPR: number | null;
  selectedIssue: number | null;
  prRefreshTrigger: number;
  issueRefreshTrigger: number;

  // Git/GitHub actions
  setGitHubUser: (user: GitHubUser | null) => void;
  setGitHubAccounts: (accounts: { username: string; label: string; avatarUrl: string }[]) => void;
  setSelectedPR: (n: number | null) => void;
  setSelectedIssue: (n: number | null) => void;
  incrementPRRefresh: () => void;
  incrementIssueRefresh: () => void;

  // Navigation
  activeSidebarSection: SidebarSection | null;
  activeTab: string | null; // 'chat' | agent process id | null (when sidebar active)
  openFiles: string[];
  activeOpenFile: string | null;
  openFileDiffs: Record<string, Array<{ oldStart: number; oldLines: string[]; newStart: number; newLines: string[] }>>;
  currentBranch: string | null;

  // Terminal
  terminalHistory: string[];
  terminalOutput: TerminalLine[];
  terminalRunning: boolean;

  // Multi-terminal
  terminals: Record<string, TerminalTab>;
  activeTerminalId: string | null;

  // Living agent phrases
  activePhrases: Record<string, string>;
  fetchPhrase: (agentId: string, situation: string) => Promise<string>;
  directorConfig: { characterKey: string; displayName: string; title: string };
  directorSpritePhrase: string | null;

  // Workspace live feed
  workspaceFeed: Array<{ agentId: string; section: string; fileName: string; title: string; type: string; timestamp: number }>;
  workspaceAnalyzing: string | null;

  // Asana status (populated by asana-pm agent responses)
  asanaLastReport: string | null;
  asanaLastUpdated: number | null;
  setAsanaReport: (report: string) => void;

  // Asana structured data
  asanaData: AsanaData | null;
  asanaTaskDetail: Record<string, AsanaTaskDetail>;
  asanaActiveView: "dashboard" | "detail" | "log";
  asanaSelectedTask: string | null;
  setAsanaData: (data: AsanaData) => void;
  setAsanaTaskDetail: (gid: string, detail: AsanaTaskDetail) => void;
  setAsanaActiveView: (view: "dashboard" | "detail" | "log") => void;
  setAsanaSelectedTask: (gid: string | null) => void;

  // Activity log (for UI timeline)
  activityLog: DailyLogEntry[];
  addActivityEntry: (entry: DailyLogEntry) => void;
  setActivityLog: (entries: DailyLogEntry[]) => void;

  // Navigation actions
  setActiveSidebarSection: (section: SidebarSection | null) => void;
  setActiveTab: (tab: string) => void;
  openFile: (path: string, diff?: Array<{ oldStart: number; oldLines: string[]; newStart: number; newLines: string[] }>) => void;
  closeFile: (path: string) => void;
  setActiveOpenFile: (path: string | null) => void;
  setCurrentBranch: (branch: string | null) => void;

  // Terminal actions
  addTerminalCommand: (cmd: string) => void;
  appendTerminalOutput: (line: TerminalLine) => void;
  clearTerminalOutput: () => void;
  setTerminalRunning: (running: boolean) => void;
  addTerminalTab: (tab: TerminalTab) => void;
  removeTerminalTab: (id: string) => void;
  setActiveTerminalId: (id: string | null) => void;
  setTerminalAlive: (id: string, alive: boolean) => void;

  // Workspace actions
  appendWorkspaceFeed: (item: { agentId: string; section: string; fileName: string; title: string; type: string }) => void;
  setWorkspaceAnalyzing: (agentId: string | null) => void;

  // Agent process actions
  addAgentProcess: (id: string, agentType: string, prompt: string) => void;
  updateAgentProcessStatus: (id: string, status: string) => void;
  appendAgentMessage: (id: string, msg: AgentMessage) => void;
  appendToLastAssistantMessage: (id: string, text: string) => void;
  replaceLastAssistantMessage: (id: string, text: string) => void;
  removeAgentProcess: (id: string) => void;
  setAgentPromptSuggestions: (id: string, suggestions: string[]) => void;
  setAgentModel: (id: string, model: string) => void;
  markAgentCompacted: (id: string) => void;
  addAgentCheckpoint: (id: string, checkpoint: FileCheckpoint) => void;
  setAgentAvailableModels: (id: string, models: Array<{value: string; displayName: string}>) => void;

  // API Panel
  apiCollections: ApiCollection[];
  apiTabs: ApiTab[];
  apiActiveTabId: string | null;
  apiEnvironments: ApiEnvironment[];
  apiSelectedEnvId: string | null;
  apiLocalOverrides: Record<string, string>;
  apiLoading: boolean;
  apiSavedSnapshots: SavedSnapshot[];
  setApiCollections: (collections: ApiCollection[]) => void;
  addApiTab: (tab: ApiTab) => void;
  removeApiTab: (id: string) => void;
  setActiveApiTab: (id: string | null) => void;
  updateApiTab: (id: string, partial: Partial<ApiTab>) => void;
  setApiEnvironments: (envs: ApiEnvironment[]) => void;
  setApiSelectedEnvId: (id: string | null) => void;
  setApiLocalOverrides: (overrides: Record<string, string>) => void;
  setApiLoading: (loading: boolean) => void;
  setApiSavedSnapshots: (snapshots: SavedSnapshot[]) => void;

  // Voice
  voiceConfig: VoiceConfig;
  voiceQueue: Array<{
    agentId: string;
    chatId: string;
    text: string;
    audio: ArrayBuffer | null;
    duration: number;
    priority: "approval" | "error" | "completion" | "explanation";
  }>;
  voiceSpeaking: string | null;
  setVoiceConfig: (update: Partial<VoiceConfig>) => void;
  toggleVoiceForChat: (chatId: string) => void;
  enqueueVoice: (item: OfficeStore["voiceQueue"][0]) => void;
  dequeueVoice: () => void;
  setVoiceSpeaking: (agentId: string | null) => void;

  // Remote auth state
  sessionToken: string | null;     // In-memory only (NOT persisted) — for WS fallback auth
  sessionId: string | null;        // Persisted — to detect stale sessions on reload
  isAuthenticated: boolean;
  isRemote: boolean;               // Computed once from hostname at store load
  ownerName: string | null;        // Machine name shown in remote banner
  remoteSessionAlert: string | null; // Alert message from 4h timer
  setSession: (token: string, sessionId: string, ownerName: string) => void;
  clearSession: () => void;
}

function metasToAgents(metas: AgentMeta[]): Record<string, Agent> {
  const agents: Record<string, Agent> = {};
  for (const m of metas) {
    agents[m.id] = { ...m, state: "idle", progress: undefined };
  }
  return agents;
}

export const useOfficeStore = create<OfficeStore>()(
  persist(
    (set, get) => ({
      projectPath: null,
      projectName: null,
      agents: {},
      personalities: {},
      selectedAgentId: null,
      activity: [],
      chatMessages: [],
      chatDraft: null,
      agentProcesses: {},
      hiddenProjects: [],
      recentProjects: [],
      cliStreaming: false,
      cliTasks: [],
      cliPromptSuggestions: [],
      cliIsCompacted: false,
      cliAvailableModels: [],
      cliCurrentModel: null,
      cliCheckpoints: [],
      cliNeedsRestart: false,
      companionOpen: false,
      companionMessages: [],
      companionBusy: false,
      companionThinking: false,
      companionActivity: null,
      companionLmStudioAvailable: false,
      companionModelId: null,
      companionModelLoaded: false,
      companionMeetingMode: false,
      companionMeetingResumedFrom: null,
      companionMeetingId: null,
      companionMeetingSegments: [],
      companionMeetingMemory: { summary: "", actionItems: [], openQuestions: [], updatedAt: null },
      companionMeetingDispatches: [],
      companionSpeakOutput: false,

      // Navigation
      activeSidebarSection: null,
      activeTab: 'chat',
      openFiles: [],
      activeOpenFile: null,
      openFileDiffs: {},
      currentBranch: null,

      // Terminal
      terminalHistory: [],
      terminalOutput: [],
      terminalRunning: false,

      // Multi-terminal
      terminals: {},
      activeTerminalId: null,

      // Living agent phrases
      activePhrases: {},
      directorConfig: {
        characterKey: "johnnysilverhand",
        displayName: "Johnny",
        title: "El Gerente",
      },
      directorSpritePhrase: null,
      fetchPhrase: async (agentId, situation) => {
        const key = `${agentId}:${situation}`;
        const existing = get().activePhrases[key];
        if (existing) return existing;
        try {
          const res = await fetch(`/api/office/agent-phrase/${agentId}/${situation}`);
          if (!res.ok) return "...";
          const data = await res.json();
          set(s => ({ activePhrases: { ...s.activePhrases, [key]: data.phrase } }));
          return data.phrase;
        } catch {
          return "...";
        }
      },

      // Workspace live feed
      workspaceFeed: [],
      workspaceAnalyzing: null,

      asanaLastReport: null,
      asanaLastUpdated: null,
      setAsanaReport: (report) => set({ asanaLastReport: report, asanaLastUpdated: Date.now() }),

      // Asana structured data
      asanaData: null,
      asanaTaskDetail: {},
      asanaActiveView: "dashboard" as const,
      asanaSelectedTask: null,
      setAsanaData: (data) => set({ asanaData: data }),
      setAsanaTaskDetail: (gid, detail) => set((s) => ({ asanaTaskDetail: { ...s.asanaTaskDetail, [gid]: detail } })),
      setAsanaActiveView: (view) => set({ asanaActiveView: view }),
      setAsanaSelectedTask: (gid) => set({ asanaSelectedTask: gid }),

      // Activity log
      activityLog: [],
      addActivityEntry: (entry) => set((s) => ({ activityLog: [...s.activityLog, entry] })),
      setActivityLog: (entries) => set({ activityLog: entries }),

      // Git/GitHub state
      githubUser: null,
      githubAccounts: [],
      selectedPR: null,
      selectedIssue: null,
      prRefreshTrigger: 0,
      issueRefreshTrigger: 0,

      // Connected projects
      connectedProjects: [],
      setConnectedProjects: (projects) => set({ connectedProjects: projects }),

      // Workflows
      availableWorkflows: [],
      activeWorkflows: [],
      workflowHistory: [],
      setAvailableWorkflows: (wfs) => set({ availableWorkflows: wfs }),
      setActiveWorkflows: (wfs) => set({ activeWorkflows: wfs }),
      setWorkflowHistory: (history) => set({ workflowHistory: history }),

      // Memory
      memoryFiles: [],
      pendingLearnings: [],
      setMemoryFiles: (files) => set({ memoryFiles: files }),
      setPendingLearnings: (pending) => set({ pendingLearnings: pending }),
      addPendingLearnings: (proposals) =>
        set((s) => ({
          pendingLearnings: [...s.pendingLearnings, ...proposals],
        })),
      removePendingLearning: (id) =>
        set((s) => ({
          pendingLearnings: s.pendingLearnings.filter((p) => p.id !== id),
        })),

      hideProject: (path) =>
        set((s) => ({
          hiddenProjects: s.hiddenProjects.includes(path)
            ? s.hiddenProjects
            : [...s.hiddenProjects, path],
        })),

      unhideProject: (path) =>
        set((s) => ({
          hiddenProjects: s.hiddenProjects.filter((p) => p !== path),
        })),

      removeRecentProject: (path) =>
        set((s) => ({
          recentProjects: s.recentProjects.filter((p) => p.path !== path),
        })),

      setProject: (name, path, metas, extra) => {
        // Clean ALL previous project state before switching
        // Use server-provided personalities when available (consistent hash),
        // otherwise regenerate with same args as server (id as name, empty role)
        const serverP = extra?.agentPersonalities;
        const personalities: Record<string, AgentPersonality> = {};
        for (const m of metas) {
          personalities[m.id] = serverP?.[m.id] || getPersonality(m.id, m.id, '');
        }
        // Update recent projects (move to front, max 10)
        const prevRecent = get().recentProjects.filter((p) => p.path !== path);
        const recentProjects = [{ name, path }, ...prevRecent].slice(0, 10);

        const updates: any = {
          projectName: name,
          projectPath: path,
          agents: metasToAgents(metas),
          personalities,
          recentProjects,
          chatMessages: [],
          availableWorkflows: [],
          activeWorkflows: [],
          workflowHistory: [],
        };
        if (extra?.directorConfig) {
          updates.directorConfig = extra.directorConfig;
        }
        set(updates);
        // Reconnect WebSocket for the new project (dynamic import to avoid circular dep)
        import("./ws-client").then(({ connectWS }) => connectWS(path)).catch(() => {});
      },

      reconnect: async () => {
        const { projectPath } = get();
        if (!projectPath) return;
        try {
          const res = await fetch(`/api/connect`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path: projectPath }),
          });
          if (!res.ok) {
            set({ projectPath: null, projectName: null, agents: {} });
            return;
          }
          const data = await res.json();
          // Use server-provided personalities when available (consistent hash),
          // otherwise regenerate with same args as server (id as name, empty role)
          const serverP = data.agentPersonalities as Record<string, AgentPersonality> | undefined;
          const personalities: Record<string, AgentPersonality> = {};
          for (const m of (data.agents as AgentMeta[])) {
            personalities[m.id] = serverP?.[m.id] || getPersonality(m.id, m.id, '');
          }
          const updates: any = { projectName: data.projectName, agents: metasToAgents(data.agents), personalities };
          if (data.directorConfig) {
            updates.directorConfig = data.directorConfig;
          }
          set(updates);
        } catch {
          // Server not running
        }
      },

      disconnect: () =>
        set({
          projectPath: null, projectName: null, agents: {},
          selectedAgentId: null, activity: [], agentProcesses: {},
          // Keep terminals — they persist on the server and are restored on reconnect
        }),

      updateAgentState: (agentId, state) =>
        set((s) => {
          const agent = s.agents[agentId];
          if (!agent) {
            console.log(`[store] updateAgentState: agent "${agentId}" NOT FOUND`);
            return s;
          }
          console.log(`[store] updateAgentState: ${agentId} ${agent.state} → ${state}`);
          return { agents: { ...s.agents, [agentId]: { ...agent, state } } };
        }),

      updateAgentProgress: (agentId, progress) =>
        set((s) => {
          const agent = s.agents[agentId];
          if (!agent) return s;
          return { agents: { ...s.agents, [agentId]: { ...agent, progress } } };
        }),

      addAgent: (meta) =>
        set((s) => ({
          agents: { ...s.agents, [meta.id]: { ...meta, state: "idle", progress: undefined } },
          personalities: s.personalities[meta.id]
            ? s.personalities
            : { ...s.personalities, [meta.id]: getPersonality(meta.id, meta.id, '') },
        })),

      addActivity: (event) =>
        set((s) => ({
          activity: [event, ...s.activity].slice(0, MAX_ACTIVITY),
        })),

      selectAgent: (id) => set({ selectedAgentId: id }),
      theme: 'pixelart' as ThemeId,
      setTheme: (theme) => set({ theme }),
      showCity: true,
      toggleCity: () => set((s) => ({ showCity: !s.showCity })),
      currentScene: 'city' as const,
      currentBuildingId: null,
      buildingGroups: [],
      enterBuilding: (buildingId) => set({ currentScene: 'interior', currentBuildingId: buildingId }),
      exitToCity: () => set({ currentScene: 'city', currentBuildingId: null }),
      setBuildingGroups: (groups) => set({ buildingGroups: groups }),

      // ─── Chat Messages ──────────────────────────────────

      appendChatMessage: (msg) =>
        set((s) => ({
          chatMessages: [...s.chatMessages, msg].slice(-MAX_AGENT_MESSAGES),
        })),

      appendToLastChatAssistant: (text) =>
        set((s) => {
          const msgs = [...s.chatMessages];
          const last = msgs[msgs.length - 1];
          if (last?.role === "assistant" && Date.now() - last.timestamp < 30000) {
            msgs[msgs.length - 1] = { ...last, content: last.content + text };
          } else {
            msgs.push({ role: "assistant", content: text, timestamp: Date.now() });
          }
          return { chatMessages: msgs.slice(-MAX_AGENT_MESSAGES) };
        }),

      clearChat: () => set({ chatMessages: [] }),
      setChatDraft: (text) => set({ chatDraft: text }),

      // CLI state actions
      setCliStreaming: (v) => set({ cliStreaming: v }),
      addCliTask: (task) => set((s) => ({ cliTasks: [...s.cliTasks, task] })),
      updateCliTask: (taskId, update) => set((s) => ({
        cliTasks: s.cliTasks.map((t) => t.id === taskId ? { ...t, ...update } : t),
      })),
      setCliPromptSuggestions: (suggestions) => set({ cliPromptSuggestions: suggestions }),
      setCliCompacted: () => set({ cliIsCompacted: true }),
      setCliAvailableModels: (models) => set({ cliAvailableModels: models }),
      setCliCurrentModel: (model) => set({ cliCurrentModel: model }),
      addCliCheckpoint: (checkpoint) => set((s) => ({ cliCheckpoints: [...s.cliCheckpoints, checkpoint] })),
      setCliNeedsRestart: (v) => set({ cliNeedsRestart: v }),

      // Git/GitHub actions
      setGitHubUser: (user) => set({ githubUser: user }),
      setGitHubAccounts: (accounts) => set({ githubAccounts: accounts }),
      setSelectedPR: (n) => set({ selectedPR: n }),
      setSelectedIssue: (n) => set({ selectedIssue: n }),
      incrementPRRefresh: () => set((s) => ({ prRefreshTrigger: s.prRefreshTrigger + 1 })),
      incrementIssueRefresh: () => set((s) => ({ issueRefreshTrigger: s.issueRefreshTrigger + 1 })),

      resetCliState: () => set({
        cliStreaming: false, cliTasks: [], cliPromptSuggestions: [],
        cliIsCompacted: false, cliCheckpoints: [], cliCurrentModel: null, cliNeedsRestart: false,
      }),

      // Companion actions
      toggleCompanion: () => set((s) => ({ companionOpen: !s.companionOpen })),
      setCompanionOpen: (open) => set({ companionOpen: open }),
      appendCompanionMessage: (msg) => set((s) => {
        // Replace in place if a message with this id already exists — the
        // companion session re-emits assistant turns after injecting the
        // voice-block fallback, and React needs stable unique keys.
        const idx = s.companionMessages.findIndex((m) => m.id === msg.id);
        if (idx >= 0) {
          const next = s.companionMessages.slice();
          next[idx] = msg;
          return { companionMessages: next };
        }
        return { companionMessages: [...s.companionMessages, msg] };
      }),
      replaceCompanionMessages: (msgs) => set({ companionMessages: msgs }),
      clearCompanionMessages: () => set({ companionMessages: [] }),
      setCompanionBusy: (busy) => set({ companionBusy: busy }),
      setCompanionThinking: (v) => set({ companionThinking: v }),
      setCompanionActivity: (v) => set({ companionActivity: v }),
      setCompanionLmStudioAvailable: (v) => set({ companionLmStudioAvailable: v }),
      setCompanionModelStatus: ({ modelId, modelLoaded }) =>
        set({ companionModelId: modelId, companionModelLoaded: modelLoaded }),
      setCompanionMeetingMode: (v) => set({ companionMeetingMode: v }),
      appendMeetingSegment: (segment) => set((s) => ({
        companionMeetingSegments: [...s.companionMeetingSegments, segment].slice(-200),
      })),
      clearMeetingSegments: () => set({ companionMeetingSegments: [] }),
      setCompanionMeetingMemory: (memory) => set({ companionMeetingMemory: memory }),
      upsertMeetingDispatch: (d) => set((s) => {
        const idx = s.companionMeetingDispatches.findIndex((x) => x.sessionId === d.sessionId);
        if (idx >= 0) {
          const next = s.companionMeetingDispatches.slice();
          next[idx] = d;
          return { companionMeetingDispatches: next };
        }
        return { companionMeetingDispatches: [...s.companionMeetingDispatches, d] };
      }),
      setCompanionMeetingDispatches: (dispatches) => set({ companionMeetingDispatches: dispatches }),
      setCompanionMeetingResumedFrom: (v) => set({ companionMeetingResumedFrom: v }),
      setCompanionMeetingId: (id) => set({ companionMeetingId: id }),
      setCompanionSpeakOutput: (v) => set({ companionSpeakOutput: v }),

      // Navigation actions
      setActiveSidebarSection: (section) => set((s) => ({
        activeSidebarSection: section,
        activeTab: section ? null : s.activeTab || 'chat',
      })),
      setActiveTab: (tab) => set({
        activeTab: tab,
        activeSidebarSection: null,
      }),
      openFile: (path, diff) => set((s) => ({
        openFiles: s.openFiles.includes(path) ? s.openFiles : [...s.openFiles, path],
        activeOpenFile: path,
        openFileDiffs: diff ? { ...s.openFileDiffs, [path]: diff } : s.openFileDiffs,
      })),
      closeFile: (path) => set((s) => {
        const remaining = s.openFiles.filter((f) => f !== path);
        const { [path]: _, ...diffs } = s.openFileDiffs;
        return {
          openFiles: remaining,
          activeOpenFile: s.activeOpenFile === path
            ? (remaining.length > 0 ? remaining[remaining.length - 1] : null)
            : s.activeOpenFile,
          openFileDiffs: diffs,
        };
      }),
      setActiveOpenFile: (path) => set({ activeOpenFile: path }),
      setCurrentBranch: (branch) => set({ currentBranch: branch }),

      // Terminal actions
      addTerminalCommand: (cmd) => set((s) => ({
        terminalHistory: [...s.terminalHistory.slice(-99), cmd],
      })),
      appendTerminalOutput: (line) => set((s) => ({
        terminalOutput: [...s.terminalOutput.slice(-999), line],
      })),
      clearTerminalOutput: () => set({ terminalOutput: [] }),
      setTerminalRunning: (running) => set({ terminalRunning: running }),

      addTerminalTab: (tab) =>
        set((s) => ({
          terminals: { ...s.terminals, [tab.id]: tab },
          activeTerminalId: tab.id,
        })),

      removeTerminalTab: (id) =>
        set((s) => {
          const { [id]: _, ...rest } = s.terminals;
          const ids = Object.keys(rest);
          return {
            terminals: rest,
            activeTerminalId: s.activeTerminalId === id
              ? (ids[ids.length - 1] || null)
              : s.activeTerminalId,
          };
        }),

      setActiveTerminalId: (id) => set({ activeTerminalId: id }),

      setTerminalAlive: (id, alive) =>
        set((s) => {
          const tab = s.terminals[id];
          if (!tab) return s;
          return { terminals: { ...s.terminals, [id]: { ...tab, alive } } };
        }),

      // Workspace actions
      appendWorkspaceFeed: (item) => set((s) => ({
        workspaceFeed: [...s.workspaceFeed.slice(-50), { ...item, timestamp: Date.now() }],
        workspaceAnalyzing: null,
      })),
      setWorkspaceAnalyzing: (agentId) => set({ workspaceAnalyzing: agentId }),

      // ─── Agent Process Actions ───────────────────────────

      addAgentProcess: (id, agentType, prompt) =>
        set((s) => ({
          agentProcesses: {
            ...s.agentProcesses,
            [id]: { id, agentType, prompt, status: "starting", messages: [], toolsUsed: [], tokenCount: 0, currentCost: 0, filesModified: [], filesRead: [], tasks: [], promptSuggestions: [], model: null, isCompacted: false, checkpoints: [], availableModels: [], needsRelaunch: false },
          },
        })),

      updateAgentProcessStatus: (id, status) =>
        set((s) => {
          const proc = s.agentProcesses[id];
          if (!proc) return s;
          return {
            agentProcesses: {
              ...s.agentProcesses,
              [id]: { ...proc, status },
            },
          };
        }),

      appendAgentMessage: (id, msg) =>
        set((s) => {
          const proc = s.agentProcesses[id];
          if (!proc) return s;
          return {
            agentProcesses: {
              ...s.agentProcesses,
              [id]: {
                ...proc,
                messages: [...proc.messages, msg].slice(-MAX_AGENT_MESSAGES),
              },
            },
          };
        }),

      appendToLastAssistantMessage: (id, text) =>
        set((s) => {
          const proc = s.agentProcesses[id];
          if (!proc) return s;
          const msgs = [...proc.messages];
          const last = msgs[msgs.length - 1];
          if (last?.role === "assistant" && Date.now() - last.timestamp < 30000) {
            msgs[msgs.length - 1] = { ...last, content: last.content + text };
          } else {
            msgs.push({ role: "assistant", content: text, timestamp: Date.now() });
          }
          return {
            agentProcesses: {
              ...s.agentProcesses,
              [id]: { ...proc, messages: msgs.slice(-MAX_AGENT_MESSAGES) },
            },
          };
        }),

      replaceLastAssistantMessage: (id, text) =>
        set((s) => {
          const proc = s.agentProcesses[id];
          if (!proc) return s;
          const msgs = [...proc.messages];
          // Find last assistant message and replace its content with full text
          for (let i = msgs.length - 1; i >= 0; i--) {
            if (msgs[i].role === "assistant") {
              msgs[i] = { ...msgs[i], content: text };
              break;
            }
          }
          return {
            agentProcesses: {
              ...s.agentProcesses,
              [id]: { ...proc, messages: msgs },
            },
          };
        }),

      removeAgentProcess: (id) =>
        set((s) => {
          const { [id]: _, ...rest } = s.agentProcesses;
          return { agentProcesses: rest };
        }),

      setAgentPromptSuggestions: (id, suggestions) =>
        set((s) => {
          const proc = s.agentProcesses[id];
          if (!proc) return s;
          return {
            agentProcesses: { ...s.agentProcesses, [id]: { ...proc, promptSuggestions: suggestions } },
          };
        }),

      setAgentModel: (id, model) =>
        set((s) => {
          const proc = s.agentProcesses[id];
          if (!proc) return s;
          return {
            agentProcesses: { ...s.agentProcesses, [id]: { ...proc, model } },
          };
        }),

      markAgentCompacted: (id) =>
        set((s) => {
          const proc = s.agentProcesses[id];
          if (!proc) return s;
          return {
            agentProcesses: { ...s.agentProcesses, [id]: { ...proc, isCompacted: true } },
          };
        }),

      addAgentCheckpoint: (id, checkpoint) =>
        set((s) => {
          const proc = s.agentProcesses[id];
          if (!proc) return s;
          return {
            agentProcesses: { ...s.agentProcesses, [id]: { ...proc, checkpoints: [...proc.checkpoints, checkpoint] } },
          };
        }),

      setAgentAvailableModels: (id, models) =>
        set((s) => {
          const proc = s.agentProcesses[id];
          if (!proc) return s;
          return {
            agentProcesses: { ...s.agentProcesses, [id]: { ...proc, availableModels: models } },
          };
        }),

      // ─── API Panel State & Actions ───────────────────────

      apiCollections: [],
      apiTabs: [],
      apiActiveTabId: null,
      apiEnvironments: [],
      apiSelectedEnvId: null,
      apiLocalOverrides: {},
      apiLoading: false,
      apiSavedSnapshots: [],
      setApiCollections: (collections) => set({ apiCollections: collections }),
      addApiTab: (tab) => set((s) => {
        const tabs = s.apiTabs.length >= 10
          ? [...s.apiTabs.slice(1), tab]
          : [...s.apiTabs, tab];
        return { apiTabs: tabs, apiActiveTabId: tab.id };
      }),
      removeApiTab: (id) => set((s) => {
        const tabs = s.apiTabs.filter((t) => t.id !== id);
        const activeId = s.apiActiveTabId === id
          ? (tabs.length > 0 ? tabs[tabs.length - 1].id : null)
          : s.apiActiveTabId;
        return { apiTabs: tabs, apiActiveTabId: activeId };
      }),
      setActiveApiTab: (id) => set({ apiActiveTabId: id }),
      updateApiTab: (id, partial) => set((s) => ({
        apiTabs: s.apiTabs.map((t) => t.id === id ? { ...t, ...partial } : t),
      })),
      setApiEnvironments: (envs) => set({ apiEnvironments: envs }),
      setApiSelectedEnvId: (id) => set({ apiSelectedEnvId: id }),
      setApiLocalOverrides: (overrides) => set({ apiLocalOverrides: overrides }),
      setApiLoading: (loading) => set({ apiLoading: loading }),
      setApiSavedSnapshots: (snapshots) => set({ apiSavedSnapshots: snapshots }),

      // ─── Voice State & Actions ───────────────────────────

      voiceConfig: { globalEnabled: false, perChat: {}, volume: 0.8, speed: 1.0, pushToTalkKey: "Ctrl+Space" },
      voiceQueue: [],
      voiceSpeaking: null,

      setVoiceConfig: (update) => set((s) => ({
        voiceConfig: { ...s.voiceConfig, ...update },
      })),

      toggleVoiceForChat: (chatId) => set((s) => {
        const current = s.voiceConfig.perChat[chatId];
        const globalDefault = s.voiceConfig.globalEnabled;
        const newValue = current !== undefined ? !current : !globalDefault;
        return {
          voiceConfig: {
            ...s.voiceConfig,
            perChat: { ...s.voiceConfig.perChat, [chatId]: newValue },
          },
        };
      }),

      enqueueVoice: (item) => set((s) => {
        const queue = [...s.voiceQueue, item];
        if (queue.length > 3) {
          const priorityOrder = ["approval", "error", "completion", "explanation"];
          queue.sort((a, b) => priorityOrder.indexOf(a.priority) - priorityOrder.indexOf(b.priority));
          queue.length = 3;
        }
        return { voiceQueue: queue };
      }),

      dequeueVoice: () => set((s) => ({
        voiceQueue: s.voiceQueue.slice(1),
      })),

      setVoiceSpeaking: (agentId) => set({ voiceSpeaking: agentId }),

      // Remote auth state
      sessionToken: null,
      sessionId: null,
      isAuthenticated: false,
      ownerName: null,
      remoteSessionAlert: null,
      isRemote: (() => {
        const h = typeof window !== "undefined" ? window.location.hostname : "localhost";
        return h !== "localhost" && h !== "127.0.0.1" && h !== "0.0.0.0";
      })(),
      setSession: (token, sessionId, ownerName) => set({ sessionToken: token, sessionId, isAuthenticated: true, ownerName }),
      clearSession: () => set({ sessionToken: null, sessionId: null, isAuthenticated: false, ownerName: null }),
    }),
    {
      name: "oficina-store",
      version: 7,
      partialize: (state) => ({
        projectPath: state.projectPath,
        projectName: state.projectName,
        showCity: state.showCity,
        hiddenProjects: state.hiddenProjects,
        recentProjects: state.recentProjects,
        activeSidebarSection: state.activeSidebarSection,
        openFiles: state.openFiles,
        activeOpenFile: state.activeOpenFile,
        theme: state.theme,
        voiceConfig: state.voiceConfig,
        companionSpeakOutput: state.companionSpeakOutput,
        apiActiveTabId: state.apiActiveTabId,
        apiTabs: state.apiTabs.map((t) => ({
          ...t,
          response: null,
          error: null,
          sending: false,
        })),
        sessionId: state.sessionId,
        ownerName: state.ownerName,
      }),
      migrate: (persisted: unknown, version: number) => {
        const state = persisted as Record<string, unknown>;
        if (version < 2) {
          if ('showBuilding' in state) {
            state.showCity = state.showBuilding;
            delete state.showBuilding;
          }
        }
        if (version < 3) {
          if (!state.theme) {
            state.theme = 'pixelart';
          }
        }
        if (version < 4) {
          // No new persisted fields — personalities are in-memory only
        }
        if (version < 5) {
          state.apiTabs = [];
          state.apiActiveTabId = null;
          delete (state as any).apiActiveRequest;
          delete (state as any).apiActiveResponse;
        }
        if (version < 6) {
          state.sessionId = null;
          state.ownerName = null;
        }
        if (version < 7) {
          state.recentProjects = [];
        }
        return state as never;
      },
    },
  ),
);
