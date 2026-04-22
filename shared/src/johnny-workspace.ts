export interface JohnnyNote {
  id: string;
  ts: string;
  text: string;
  source: "auto" | "user";
  tags?: string[];
}

export interface JohnnyReminder {
  id: string;
  ts: string;
  triggerAt: string;
  text: string;
  source: "auto" | "user";
  resolved: boolean;
  resolvedAt?: string;
}

export interface JohnnyDecision {
  id: string;
  ts: string;
  text: string;
  context?: string;
  resolved: boolean;
  resolution?: string;
  resolvedAt?: string;
}

export interface JohnnyList {
  id: string;
  ts: string;
  title: string;
  items: Array<{ text: string; done: boolean }>;
}
