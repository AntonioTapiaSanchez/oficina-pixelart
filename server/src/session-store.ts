/**
 * Session Store — persists WS events to disk so clients can restore on reconnect.
 *
 * Two layers:
 * 1. In-memory buffer: fast access for reconnecting clients (server still running)
 * 2. Disk persistence: survives server restart (power outage, crash)
 *
 * Events are stored per-session (cli or agent-{id}).
 * Max 300 events per session to avoid unbounded growth.
 */

import { writeFile, readFile, mkdir, readdir, unlink } from "fs/promises";
import { join } from "path";

export interface StoredEvent {
  type: string;
  [key: string]: unknown;
}

interface SessionBuffer {
  sessionKey: string;
  events: StoredEvent[];
  status: string;
  agentType?: string;
  prompt?: string;
  startedAt: number;
  dirty: boolean; // needs disk flush
}

const MAX_EVENTS = 300;
const FLUSH_INTERVAL_MS = 5_000; // flush to disk every 5s

const sessions = new Map<string, SessionBuffer>();
let persistDir: string | null = null;
let flushTimer: ReturnType<typeof setInterval> | null = null;

// ─── Init ──────────────────────────────────────────────────

export function initSessionStore(projectPath: string): void {
  persistDir = join(projectPath, ".claude", "oficina", "sessions");
  mkdir(persistDir, { recursive: true }).catch(() => {});

  // Start periodic flush
  if (flushTimer) clearInterval(flushTimer);
  flushTimer = setInterval(flushAllDirty, FLUSH_INTERVAL_MS);
}

export function shutdownSessionStore(): void {
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = null;
  }
  // Final flush
  flushAllDirty();
}

// ─── Record events ─────────────────────────────────────────

export function recordCliEvent(event: StoredEvent): void {
  getOrCreate("cli").events.push(event);
  trimAndDirty("cli");
}

export function recordAgentEvent(agentId: string, event: StoredEvent): void {
  const buf = getOrCreate(agentId);
  buf.events.push(event);
  trimAndDirty(agentId);
}

export function initAgentSession(agentId: string, agentType: string, prompt: string): void {
  const buf = getOrCreate(agentId);
  buf.agentType = agentType;
  buf.prompt = prompt;
  buf.status = "starting";
  buf.startedAt = Date.now();
  buf.dirty = true;
}

export function updateSessionStatus(sessionKey: string, status: string): void {
  const buf = sessions.get(sessionKey);
  if (buf) {
    buf.status = status;
    buf.dirty = true;
  }
}

export function clearCliSession(): void {
  sessions.delete("cli");
  if (persistDir) {
    unlink(join(persistDir, "cli.json")).catch(() => {});
  }
}

export function clearAgentSession(agentId: string): void {
  sessions.delete(agentId);
  if (persistDir) {
    unlink(join(persistDir, `${sanitize(agentId)}.json`)).catch(() => {});
  }
}

// ─── Restore snapshot for reconnecting clients ─────────────

export interface RestoreSnapshot {
  cli: {
    events: StoredEvent[];
    status: string;
  };
  agents: Record<string, {
    agentType: string;
    prompt: string;
    status: string;
    events: StoredEvent[];
    startedAt: number;
  }>;
}

export function getRestoreSnapshot(): RestoreSnapshot {
  const cliBuf = sessions.get("cli");
  const snapshot: RestoreSnapshot = {
    cli: {
      events: cliBuf?.events || [],
      status: cliBuf?.status || "idle",
    },
    agents: {},
  };

  for (const [key, buf] of sessions) {
    if (key === "cli") continue;
    snapshot.agents[key] = {
      agentType: buf.agentType || "",
      prompt: buf.prompt || "",
      status: buf.status,
      events: buf.events,
      startedAt: buf.startedAt,
    };
  }

  return snapshot;
}

// ─── Load from disk (server restart) ───────────────────────

export async function loadFromDisk(): Promise<void> {
  if (!persistDir) return;

  try {
    const files = await readdir(persistDir);
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      try {
        const content = await readFile(join(persistDir, file), "utf-8");
        const data = JSON.parse(content) as SessionBuffer;
        // Only restore sessions that were active (not done/error)
        if (data.status === "done" || data.status === "error") {
          // Clean up finished sessions from disk
          await unlink(join(persistDir, file)).catch(() => {});
          continue;
        }
        data.dirty = false;
        sessions.set(data.sessionKey, data);
      } catch {
        // Corrupted file — skip
      }
    }
  } catch {
    // Directory doesn't exist yet — fine
  }
}

// ─── Internal helpers ──────────────────────────────────────

function getOrCreate(key: string): SessionBuffer {
  let buf = sessions.get(key);
  if (!buf) {
    buf = {
      sessionKey: key,
      events: [],
      status: key === "cli" ? "idle" : "starting",
      startedAt: Date.now(),
      dirty: true,
    };
    sessions.set(key, buf);
  }
  return buf;
}

function trimAndDirty(key: string): void {
  const buf = sessions.get(key);
  if (!buf) return;
  if (buf.events.length > MAX_EVENTS) {
    buf.events = buf.events.slice(-MAX_EVENTS);
  }
  buf.dirty = true;
}

function sanitize(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, "_");
}

async function flushAllDirty(): Promise<void> {
  if (!persistDir) return;

  for (const [, buf] of sessions) {
    if (!buf.dirty) continue;
    try {
      const filePath = join(persistDir, `${sanitize(buf.sessionKey)}.json`);
      await writeFile(filePath, JSON.stringify(buf), "utf-8");
      buf.dirty = false;
    } catch (err) {
      console.error(`[session-store] Flush error for ${buf.sessionKey}:`, err);
    }
  }
}
