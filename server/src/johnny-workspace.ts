import { mkdir, readFile, writeFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import { randomUUID } from "crypto";
import type {
  JohnnyNote,
  JohnnyReminder,
  JohnnyDecision,
  JohnnyList,
} from "@oficina/shared";

import { DATA_DIR_JOHNNY } from "./data-paths.js";

const DEFAULT_BASE = DATA_DIR_JOHNNY;

// Helper: read all lines from a JSONL file
async function readJsonl<T>(path: string): Promise<T[]> {
  try {
    const raw = await readFile(path, "utf-8");
    return raw
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

// Helper: write all items to a JSONL file (full rewrite for updates/deletes)
async function writeJsonl<T>(path: string, items: T[]): Promise<void> {
  const dir = join(path, "..");
  if (!existsSync(dir)) await mkdir(dir, { recursive: true });
  await writeFile(
    path,
    items.map((i) => JSON.stringify(i)).join("\n") + (items.length ? "\n" : ""),
    "utf-8",
  );
}

function genId(): string {
  return randomUUID().slice(0, 8);
}

// --- Notes ---

export async function addNote(
  params: { text: string; space: "ops" | "user"; tags?: string[] },
  baseDir: string = DEFAULT_BASE,
): Promise<string> {
  const id = genId();
  const note: JohnnyNote = {
    id,
    ts: new Date().toISOString(),
    text: params.text,
    source: params.space === "ops" ? "auto" : "user",
    ...(params.tags ? { tags: params.tags } : {}),
  };
  const filePath = join(baseDir, params.space, "notes.jsonl");
  const existing = await readJsonl<JohnnyNote>(filePath);
  existing.push(note);
  await writeJsonl(filePath, existing);
  return id;
}

export async function getNotes(
  params: { space?: "ops" | "user" },
  baseDir: string = DEFAULT_BASE,
): Promise<JohnnyNote[]> {
  if (params.space) {
    return readJsonl<JohnnyNote>(join(baseDir, params.space, "notes.jsonl"));
  }
  const ops = await readJsonl<JohnnyNote>(join(baseDir, "ops", "notes.jsonl"));
  const user = await readJsonl<JohnnyNote>(
    join(baseDir, "user", "notes.jsonl"),
  );
  return [...ops, ...user];
}

export async function deleteNote(
  params: { id: string },
  baseDir: string = DEFAULT_BASE,
): Promise<void> {
  for (const space of ["ops", "user"] as const) {
    const filePath = join(baseDir, space, "notes.jsonl");
    const items = await readJsonl<JohnnyNote>(filePath);
    const filtered = items.filter((n) => n.id !== params.id);
    if (filtered.length !== items.length) {
      await writeJsonl(filePath, filtered);
      return;
    }
  }
}

// --- Reminders ---

export async function addReminder(
  params: { text: string; triggerAt: string; space: "ops" | "user" },
  baseDir: string = DEFAULT_BASE,
): Promise<string> {
  const id = genId();
  const reminder: JohnnyReminder = {
    id,
    ts: new Date().toISOString(),
    triggerAt: params.triggerAt,
    text: params.text,
    source: params.space === "ops" ? "auto" : "user",
    resolved: false,
  };
  const filePath = join(baseDir, params.space, "reminders.jsonl");
  const existing = await readJsonl<JohnnyReminder>(filePath);
  existing.push(reminder);
  await writeJsonl(filePath, existing);
  return id;
}

export async function getReminders(
  params: { space?: "ops" | "user"; activeOnly?: boolean },
  baseDir: string = DEFAULT_BASE,
): Promise<JohnnyReminder[]> {
  let reminders: JohnnyReminder[];
  if (params.space) {
    reminders = await readJsonl<JohnnyReminder>(
      join(baseDir, params.space, "reminders.jsonl"),
    );
  } else {
    const ops = await readJsonl<JohnnyReminder>(
      join(baseDir, "ops", "reminders.jsonl"),
    );
    const user = await readJsonl<JohnnyReminder>(
      join(baseDir, "user", "reminders.jsonl"),
    );
    reminders = [...ops, ...user];
  }
  if (params.activeOnly) {
    reminders = reminders.filter((r) => !r.resolved);
  }
  return reminders;
}

export async function resolveReminder(
  params: { id: string },
  baseDir: string = DEFAULT_BASE,
): Promise<void> {
  for (const space of ["ops", "user"] as const) {
    const filePath = join(baseDir, space, "reminders.jsonl");
    const items = await readJsonl<JohnnyReminder>(filePath);
    const idx = items.findIndex((r) => r.id === params.id);
    if (idx !== -1) {
      items[idx].resolved = true;
      items[idx].resolvedAt = new Date().toISOString();
      await writeJsonl(filePath, items);
      return;
    }
  }
}

// --- Decisions ---

export async function addPendingDecision(
  params: { text: string; context?: string },
  baseDir: string = DEFAULT_BASE,
): Promise<string> {
  const id = genId();
  const decision: JohnnyDecision = {
    id,
    ts: new Date().toISOString(),
    text: params.text,
    ...(params.context ? { context: params.context } : {}),
    resolved: false,
  };
  const filePath = join(baseDir, "ops", "decisions.jsonl");
  const existing = await readJsonl<JohnnyDecision>(filePath);
  existing.push(decision);
  await writeJsonl(filePath, existing);
  return id;
}

export async function getPendingDecisions(
  baseDir: string = DEFAULT_BASE,
): Promise<JohnnyDecision[]> {
  const all = await readJsonl<JohnnyDecision>(
    join(baseDir, "ops", "decisions.jsonl"),
  );
  return all.filter((d) => !d.resolved);
}

export async function resolveDecision(
  params: { id: string; resolution: string },
  baseDir: string = DEFAULT_BASE,
): Promise<void> {
  const filePath = join(baseDir, "ops", "decisions.jsonl");
  const items = await readJsonl<JohnnyDecision>(filePath);
  const idx = items.findIndex((d) => d.id === params.id);
  if (idx !== -1) {
    items[idx].resolved = true;
    items[idx].resolution = params.resolution;
    items[idx].resolvedAt = new Date().toISOString();
    await writeJsonl(filePath, items);
  }
}

// --- Lists ---

export async function addList(
  params: { title: string; items: string[] },
  baseDir: string = DEFAULT_BASE,
): Promise<string> {
  const id = genId();
  const list: JohnnyList = {
    id,
    ts: new Date().toISOString(),
    title: params.title,
    items: params.items.map((text) => ({ text, done: false })),
  };
  const filePath = join(baseDir, "user", "lists.jsonl");
  const existing = await readJsonl<JohnnyList>(filePath);
  existing.push(list);
  await writeJsonl(filePath, existing);
  return id;
}

export async function getLists(
  baseDir: string = DEFAULT_BASE,
): Promise<JohnnyList[]> {
  return readJsonl<JohnnyList>(join(baseDir, "user", "lists.jsonl"));
}

export async function updateList(
  params: { id: string; items: Array<{ text: string; done: boolean }> },
  baseDir: string = DEFAULT_BASE,
): Promise<void> {
  const filePath = join(baseDir, "user", "lists.jsonl");
  const items = await readJsonl<JohnnyList>(filePath);
  const idx = items.findIndex((l) => l.id === params.id);
  if (idx !== -1) {
    items[idx].items = params.items;
    await writeJsonl(filePath, items);
  }
}

export async function deleteList(
  params: { id: string },
  baseDir: string = DEFAULT_BASE,
): Promise<void> {
  const filePath = join(baseDir, "user", "lists.jsonl");
  const items = await readJsonl<JohnnyList>(filePath);
  await writeJsonl(
    filePath,
    items.filter((l) => l.id !== params.id),
  );
}

// --- Workspace Summary ---

export async function getWorkspaceSummary(
  baseDir: string = DEFAULT_BASE,
): Promise<string> {
  const opsNotes = await readJsonl<JohnnyNote>(
    join(baseDir, "ops", "notes.jsonl"),
  );
  const userNotes = await readJsonl<JohnnyNote>(
    join(baseDir, "user", "notes.jsonl"),
  );
  const opsReminders = await readJsonl<JohnnyReminder>(
    join(baseDir, "ops", "reminders.jsonl"),
  );
  const userReminders = await readJsonl<JohnnyReminder>(
    join(baseDir, "user", "reminders.jsonl"),
  );
  const activeReminders = [...opsReminders, ...userReminders].filter(
    (r) => !r.resolved,
  );
  const decisions = await readJsonl<JohnnyDecision>(
    join(baseDir, "ops", "decisions.jsonl"),
  );
  const pendingDecisions = decisions.filter((d) => !d.resolved);
  const lists = await readJsonl<JohnnyList>(
    join(baseDir, "user", "lists.jsonl"),
  );

  const lines: string[] = [];

  if (opsNotes.length) {
    lines.push(
      `Notas ops: ${opsNotes.map((n) => `"${n.text}"`).join(" | ")}`,
    );
  }
  if (userNotes.length) {
    lines.push(
      `Notas usuario: ${userNotes.map((n) => `"${n.text}"`).join(" | ")}`,
    );
  }
  if (activeReminders.length) {
    lines.push(
      `Recordatorios activos: ${activeReminders
        .map((r) => {
          const d = new Date(r.triggerAt);
          const now = new Date();
          const isToday =
            d.toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
          const dateLabel = isToday ? "hoy" : d.toISOString().slice(0, 10);
          return `"${r.text}" (${dateLabel})`;
        })
        .join(" | ")}`,
    );
  }
  if (pendingDecisions.length) {
    lines.push(
      `Decisiones pendientes: ${pendingDecisions
        .map((d) => {
          const age = Math.round(
            (Date.now() - new Date(d.ts).getTime()) / 86400000,
          );
          return `"${d.text}" (${age}d)`;
        })
        .join(" | ")}`,
    );
  }
  if (lists.length) {
    lines.push(
      `Listas: ${lists
        .map((l) => {
          const done = l.items.filter((i) => i.done).length;
          return `"${l.title}" (${done}/${l.items.length} items)`;
        })
        .join(" | ")}`,
    );
  }

  return lines.length ? lines.join("\n") : "(vacio)";
}
