export type ActivityType =
  | "dispatch"
  | "report"
  | "analysis"
  | "implementation"
  | "agent-cancelled"
  | "agent-interrupted"
  | "agent-error"
  | "agent-timeout"
  | "decision"
  | "manual";

export interface DailyLogEntry {
  ts: string;
  actor: string;
  type: ActivityType;
  summary: string;
  detail?: unknown;
  status?: "success" | "partial" | "error" | "cancelled" | "interrupted" | "timeout";
  pending?: string[];
  originalPrompt?: string;
  turnsCompleted?: number;
  lastAction?: string;
}
