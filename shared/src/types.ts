export type AgentState = "idle" | "walking" | "working" | "done" | "failed" | "waiting_input";

export const STATE_TO_SPRITE: Record<AgentState, string> = {
  idle: "idle",
  walking: "walk",
  working: "work",
  done: "celebrate",
  failed: "fail",
  waiting_input: "idle",
};

export interface AgentMeta {
  id: string;
  name: string;
  role: string;
  spriteKey: string;
  personality: string;
  builtIn?: boolean;
}

export interface Progress {
  current: number;
  total: number;
  label: string;
}

export interface StatusFile {
  agentId: string;
  state: AgentState;
  startedAt?: string;
  completedAt?: string;
  progress?: Progress;
  error?: string;
  outputFiles?: string[];
}

export interface HookEvent {
  event: "agent:start" | "agent:progress" | "agent:complete" | "agent:error";
  agentId: string;
  projectPath: string;
  payload: Record<string, unknown>;
}

export interface ActivityEvent {
  type: "activity";
  event: string;
  agentId: string;
  agentName: string;
  timestamp: string;
  toolName?: string;
}

export type WSEvent =
  | { type: "agent:state-change"; agentId: string; state: AgentState }
  | { type: "agent:progress"; agentId: string; progress: Progress }
  | { type: "agent:discovered"; agent: AgentMeta }
  | { type: "project:connected"; projectName: string; agents: AgentMeta[] }
  | ActivityEvent
  | PermissionRequestEvent
  | PermissionTimeoutEvent
  | { type: "agent-tab:permit-all"; agentId: string }
  | { type: "memory:learning-ready"; count: number; agentName: string }
  | { type: "memory:updated"; filename: string }
  | { type: "workflow:started"; executionId: string; workflowName: string }
  | { type: "workflow:step-started"; executionId: string; stepId: string }
  | { type: "workflow:step-completed"; executionId: string; stepId: string; status: string }
  | { type: "workflow:step-data"; executionId: string; stepId: string; data: Record<string, string> }
  | { type: "workflow:gate-waiting"; executionId: string; stepId: string; gateType: string; message?: string }
  | { type: "workflow:completed"; executionId: string }
  | { type: "workflow:failed"; executionId: string; stepId: string; error: string }
  | { type: "terminal:output"; line: string; lineType: "command" | "stdout" | "stderr" }
  | { type: "terminal:exit"; code: number | null }
  | { type: "terminal:data"; terminalId: string; data: string }
  | { type: "terminal:created"; terminalId: string; name: string; createdBy: string }
  | { type: "terminal:closed"; terminalId: string }
  | { type: "terminal:input"; terminalId: string; data: string }
  | { type: "terminal:resize"; terminalId: string; cols: number; rows: number }
  | { type: "api:request-started"; requestId: string; agentId?: string; url: string; method: string }
  | { type: "api:request-completed"; requestId: string; agentId?: string; status: number; duration: number; bodyPreview: string }
  | { type: "workspace:saved"; agentId: string; section: string; fileName: string; title: string; artifactType: string }
  | { type: "workspace:analyzing"; agentId: string }
  | { type: "voice:speech-meta"; speechId: string; agentId: string; chatId: string; text: string; duration: number; priority: "approval" | "error" | "completion" | "explanation" }
  | { type: "voice:transcription"; text: string; confidence: number; lang: string }
  | { type: "voice:config-changed"; config: import("./voice-types.js").VoiceConfig }
  | { type: "remote:session_alert"; message: string }
  | { type: "asana:data"; payload: import("./asana-types.js").AsanaData }
  | { type: "activity:new-entry"; entry: import("./activity.js").DailyLogEntry }
  | { type: "johnny:workspace-update"; space: "ops" | "user"; kind: string }
  | { type: "johnny:reminder-due"; reminder: import("./johnny-workspace.js").JohnnyReminder };

export interface Agent {
  id: string;
  name: string;
  personality: string;
  role: string;
  state: AgentState;
  progress?: Progress;
  spriteKey: string;
  builtIn?: boolean;
}

// ─── Personality System ─────────────────────────────────

export type Archetype = 'detective' | 'builder' | 'runner' | 'sentinel' | 'scholar' | 'mechanic' | 'operative';

export type Gender = 'male' | 'female';

export interface AgentPersonality {
  displayName: string;
  title: string;
  characterKey: string;
  theme: 'cyberpunk' | 'matrix';
  archetype: Archetype;
  gender: Gender;
  energy: number;
  confidence: number;
  sociability: number;
  patience: number;
  voicePrompt: string;
  moveSpeed: number;
  waitMin: number;
  waitMax: number;
  idleBehavior: 'still' | 'restless' | 'curious';
  celebrationStyle: 'subtle' | 'enthusiastic' | 'cool';
}

// ─── Permission System ──────────────────────────────────

export type MessageRole = "user" | "assistant" | "system" | "tool" | "permission";

export interface PermissionRequestEvent {
  type: "agent-tab:permission_request" | "cli:permission_request";
  agentId: string;
  requestId: string;
  toolName: string;
  input: Record<string, unknown>;
}

export interface PermissionTimeoutEvent {
  type: "agent-tab:permission_timeout" | "cli:permission_timeout";
  agentId: string;
  requestId: string;
  toolName: string;
}

export interface PermissionResponse {
  requestId: string;
  decision: "allow" | "deny";
  toolName: string;
  allowAll: boolean;
}

// ─── Git Panel Redesign Types ────────────────────────────

export interface GitHubUser {
  username: string;
  label: string;
  avatarUrl: string;
}

export interface GitHubAccount extends GitHubUser {
  token: string; // encrypted blob: "aes256gcm:iv:ciphertext:tag"
}

export interface GitFileStatus {
  path: string;
  status: string; // M, A, D, ?, R, etc.
  staged: boolean;
}

export interface GitStatusEnhanced {
  branch: string;
  staged: GitFileStatus[];
  unstaged: GitFileStatus[];
  untracked: GitFileStatus[];
  conflicts: GitFileStatus[];
  clean: boolean;
}

export interface DiffHunk {
  index: number;
  header: string;
  lines: { type: "add" | "del" | "context"; content: string }[];
}

export interface DiffDetail {
  filename: string;
  hunks: DiffHunk[];
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: { page: number; per_page: number; has_next: boolean };
}

// ─── API Panel Types ────────────────────────────
export interface ApiRequest {
  id: string;
  name: string;
  method: string;
  url: string;
  headers: Array<{ key: string; value: string; enabled: boolean }>;
  params: Array<{ key: string; value: string; enabled: boolean }>;
  body: { mode: "none" | "raw" | "json" | "form-urlencoded"; content: string };
  auth: { type: "none" | "bearer" | "basic" | "apikey"; token?: string; username?: string; password?: string; apiKey?: string; apiKeyHeader?: string };
}

export interface ApiResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  duration: number;
  size: number;
}

export interface ApiCollection {
  id: string;
  uid?: string;
  name: string;
  folders: ApiFolder[];
  requests: ApiRequestMeta[];
}

export interface ApiFolder {
  id: string;
  name: string;
  folders: ApiFolder[];
  requests: ApiRequestMeta[];
}

export interface ApiRequestMeta {
  id: string;
  name: string;
  method: string;
}

export interface ApiEnvironment {
  id: string;
  name: string;
  values: Array<{ key: string; value: string; enabled: boolean }>;
}

export interface ApiTab {
  id: string;
  requestId: string;
  collectionUid: string;
  request: ApiRequest;
  originalRequest: ApiRequest;
  response: ApiResponse | null;
  error: string | null;
  sending: boolean;
  dirty: boolean;
}

export interface SavedSnapshot {
  id: string;
  name: string;
  description?: string;
  requestId: string;
  collectionUid: string;
  version: number;
  savedAt: string;
  updatedAt: string;
  updatedBy?: string;
  schemaHash: string;
  request: ApiRequest;
  response: ApiResponse;
}
