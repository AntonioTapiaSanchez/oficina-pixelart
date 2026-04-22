import { mkdir, appendFile, readFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import type { DailyLogEntry, ActivityType } from "@oficina/shared";

import { DATA_DIR_ACTIVITY } from "./data-paths.js";

const DEFAULT_DATA_DIR = DATA_DIR_ACTIVITY;

// Simple async mutex for serialized writes
let writePromise = Promise.resolve();

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function logPath(date: string, dataDir: string): string {
  return join(dataDir, `${date}.jsonl`);
}

async function ensureDir(dir: string): Promise<void> {
  if (!existsSync(dir)) await mkdir(dir, { recursive: true });
}

export async function writeEntry(
  params: { actor: string; type: ActivityType; summary: string; detail?: unknown; status?: DailyLogEntry["status"]; pending?: string[]; originalPrompt?: string; turnsCompleted?: number; lastAction?: string },
  dataDir = DEFAULT_DATA_DIR,
): Promise<DailyLogEntry> {
  const entry: DailyLogEntry = { ts: new Date().toISOString(), ...params };
  writePromise = writePromise.then(async () => {
    await ensureDir(dataDir);
    await appendFile(logPath(today(), dataDir), JSON.stringify(entry) + "\n", "utf-8");
  });
  await writePromise;
  return entry;
}

export async function readLog(date?: string, dataDir = DEFAULT_DATA_DIR): Promise<DailyLogEntry[]> {
  const file = logPath(date || today(), dataDir);
  try {
    const raw = await readFile(file, "utf-8");
    return raw.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  } catch {
    return [];
  }
}

export async function generateDigest(hours = 8, date?: string, dataDir = DEFAULT_DATA_DIR): Promise<string> {
  const entries = await readLog(date, dataDir);
  const cutoff = Date.now() - hours * 60 * 60 * 1000;
  const recent = entries.filter(e => new Date(e.ts).getTime() >= cutoff);
  const limited = recent.slice(-20);
  if (limited.length === 0) return "(sin actividad reciente)";

  const lines = limited.map(e => {
    const time = new Date(e.ts).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
    const statusTag = e.status && e.status !== "success" ? ` [${e.status}]` : "";
    const pendingTag = e.pending?.length ? ` — pendiente: ${e.pending.join(", ")}` : "";
    return `[${time}] ${e.actor}: ${e.summary}${statusTag}${pendingTag}`;
  });

  const overflow = recent.length - limited.length;
  if (overflow > 0) lines.push(`[+${overflow} eventos mas]`);
  return lines.join("\n");
}

export async function getPendingFromYesterday(dataDir = DEFAULT_DATA_DIR): Promise<DailyLogEntry[]> {
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const entries = await readLog(yesterday, dataDir);
  return entries.filter(e =>
    e.status === "partial" || e.status === "cancelled" || e.status === "interrupted" ||
    (e.pending && e.pending.length > 0)
  );
}
