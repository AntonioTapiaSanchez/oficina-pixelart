# Activity Log + Asana Tab + Johnny Workspace — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Johnny a fully context-aware assistant with a daily activity log, interactive Asana dashboard, and persistent workspace for notes/reminders.

**Architecture:** Three subsystems share MCP tools via `mcp-tools.ts`, WebSocket events via `ws-client.ts`, and Zustand state via `store.ts`. The Daily Activity Log is the backbone — agents write to it, Johnny reads digests from it. The Asana Tab renders structured JSON (not markdown). Johnny's Workspace provides persistent notes/reminders across sessions.

**Tech Stack:** TypeScript, Express, WebSocket (ws), Zustand, React, JSONL files for persistence

**Spec:** `docs/superpowers/specs/2026-03-24-activity-log-asana-tab-johnny-workspace.md`

**CRITICAL:** Do not break existing functionality. All changes are additive. Existing agent dispatch, MCP tools, and UI panels must continue working unchanged.

---

## File Map

### New Files

| File | Responsibility |
|------|---------------|
| `shared/src/activity.ts` | Types: `DailyLogEntry`, `ActivityType` |
| `shared/src/asana-types.ts` | Types: `AsanaData`, `AsanaTask`, `AsanaTaskDetail` |
| `shared/src/johnny-workspace.ts` | Types: `JohnnyNote`, `JohnnyReminder`, `JohnnyDecision`, `JohnnyList` |
| `server/src/activity-log.ts` | CRUD for daily JSONL log + digest generation |
| `server/src/johnny-workspace.ts` | CRUD for notes/reminders/decisions/lists |
| `client/src/components/AsanaDashboard.tsx` | Dashboard view with task cards |
| `client/src/components/AsanaTaskDetail.tsx` | Task detail view with notes/subtasks/comments |
| `client/src/components/AsanaLog.tsx` | Niobe activity timeline |
| `client/src/components/ActivityTimeline.tsx` | Daily activity timeline for Monitor tab |
| `client/src/components/JohnnyWorkspace.tsx` | Notes/reminders/decisions/lists UI |
| `server/tests/activity-log.test.ts` | Tests for activity log module |
| `server/tests/johnny-workspace.test.ts` | Tests for johnny workspace module |

### Modified Files

| File | Change |
|------|--------|
| `shared/src/types.ts` (lines 53-85) | Add new WSEvent variants |
| `shared/src/index.ts` (lines 1-9) | Export new modules |
| `server/src/mcp-tools.ts` (line ~1020) | Add ~15 new MCP tools |
| `server/src/agent-process.ts` (lines 434-442, 518) | Write to log on agent termination |
| `server/src/cli.ts` (line 32) | Inject activity digest + workspace summary |
| `server/src/routes.ts` (line ~640) | Add REST endpoints for activity log, workspace, asana task detail |
| `client/src/store.ts` (lines 82, 212-214, 375) | Add asanaData, activityLog, johnnyWorkspace state |
| `client/src/ws-client.ts` (lines 329-332) | Handle new WS events |
| `client/src/components/AsanaPanel.tsx` | Rewrite: view router (dashboard/detail/log) |
| `client/src/components/MonitorPanel.tsx` (line 7) | Add "Registro" and "Escritorio" tabs |
| `server/src/built-in-agents/asana-pm.md` | Add setAsanaData + reportActivity instructions |
| `.gitignore` (line 6) | Add `server/data/` |

---

## Task 1: Shared Types + Gitignore

**Files:**
- Create: `shared/src/activity.ts`
- Create: `shared/src/asana-types.ts`
- Create: `shared/src/johnny-workspace.ts`
- Modify: `shared/src/types.ts:53-85`
- Modify: `shared/src/index.ts:1-9`
- Modify: `.gitignore:6`

- [ ] **Step 1: Create `shared/src/activity.ts`**

```typescript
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
```

- [ ] **Step 2: Create `shared/src/asana-types.ts`**

```typescript
export interface AsanaData {
  user: { name: string; gid: string };
  tasks: AsanaTask[];
  teamSummary: Array<{ name: string; total: number; overdue: number }>;
  updatedAt: number;
}

export interface AsanaTask {
  gid: string;
  name: string;
  project: string;
  section: string;
  assignee: string;
  assigneeGid: string;
  dueOn: string | null;
  urgency: "overdue" | "this_week" | "on_time" | "no_date";
  notes?: string;          // Loaded on-demand in detail view
  subtasks?: AsanaTask[];  // Loaded on-demand in detail view
}

export interface AsanaTaskDetail {
  gid: string;
  notes: string;
  subtasks: AsanaTask[];
  comments: Array<{ gid: string; text: string; createdBy: string; createdAt: string }>;
  loadedAt: number;
}
```

- [ ] **Step 3: Create `shared/src/johnny-workspace.ts`**

```typescript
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
```

- [ ] **Step 4: Add new WSEvent variants to `shared/src/types.ts`**

Add before the closing of the WSEvent union type (around line 85):

```typescript
  | { type: "asana:data"; payload: import("./asana-types.js").AsanaData }
  | { type: "activity:new-entry"; entry: import("./activity.js").DailyLogEntry }
  | { type: "johnny:workspace-update"; space: "ops" | "user"; kind: string }
  | { type: "johnny:reminder-due"; reminder: import("./johnny-workspace.js").JohnnyReminder }
```

- [ ] **Step 5: Update `shared/src/index.ts` exports**

Add after existing exports:

```typescript
export * from "./activity.js";
export * from "./asana-types.js";
export * from "./johnny-workspace.js";
```

- [ ] **Step 6: Add `server/data/` to `.gitignore`**

Append:
```
server/data/
```

- [ ] **Step 7: Build shared and verify**

Run: `npm run build -w shared`
Expected: No errors

- [ ] **Step 8: Commit**

```bash
git add shared/src/activity.ts shared/src/asana-types.ts shared/src/johnny-workspace.ts shared/src/types.ts shared/src/index.ts .gitignore
git commit -m "feat: add shared types for activity log, asana data, and johnny workspace"
```

---

## Task 2: Activity Log Server Module

**Files:**
- Create: `server/src/activity-log.ts`
- Create: `server/tests/activity-log.test.ts`

- [ ] **Step 1: Write failing tests for activity log**

Create `server/tests/activity-log.test.ts`:

```typescript
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { writeEntry, readLog, generateDigest } from "../src/activity-log.js";
import { rm, readFile } from "fs/promises";
import { join } from "path";

const TEST_DATA_DIR = join(import.meta.dirname, "../.test-data");

describe("activity-log", () => {
  beforeEach(async () => { await rm(TEST_DATA_DIR, { recursive: true, force: true }); });
  afterEach(async () => { await rm(TEST_DATA_DIR, { recursive: true, force: true }); });

  it("writes and reads a single entry", async () => {
    const entry = { actor: "test-agent", type: "report" as const, summary: "Test report", status: "success" as const };
    await writeEntry(entry, TEST_DATA_DIR);
    const log = await readLog(undefined, TEST_DATA_DIR);
    expect(log).toHaveLength(1);
    expect(log[0].actor).toBe("test-agent");
    expect(log[0].summary).toBe("Test report");
    expect(log[0].ts).toBeDefined();
  });

  it("writes multiple entries and reads in order", async () => {
    await writeEntry({ actor: "a", type: "dispatch" as const, summary: "First" }, TEST_DATA_DIR);
    await writeEntry({ actor: "b", type: "report" as const, summary: "Second" }, TEST_DATA_DIR);
    const log = await readLog(undefined, TEST_DATA_DIR);
    expect(log).toHaveLength(2);
    expect(log[0].summary).toBe("First");
    expect(log[1].summary).toBe("Second");
  });

  it("generates a digest with max entries", async () => {
    for (let i = 0; i < 25; i++) {
      await writeEntry({ actor: "a", type: "report" as const, summary: `Entry ${i}` }, TEST_DATA_DIR);
    }
    const digest = await generateDigest(24, undefined, TEST_DATA_DIR);
    // Max 20 entries
    const lines = digest.split("\n").filter(l => l.startsWith("["));
    expect(lines.length).toBeLessThanOrEqual(20);
  });

  it("reads log for a specific date", async () => {
    await writeEntry({ actor: "a", type: "report" as const, summary: "Today" }, TEST_DATA_DIR);
    const log = await readLog("2020-01-01", TEST_DATA_DIR);
    expect(log).toHaveLength(0); // No entries for that date
  });

  it("includes pending items in digest", async () => {
    await writeEntry({ actor: "agent", type: "agent-cancelled" as const, summary: "Cancelled", status: "cancelled", pending: ["finish auth"] }, TEST_DATA_DIR);
    const digest = await generateDigest(8, undefined, TEST_DATA_DIR);
    expect(digest).toContain("Cancelled");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run activity-log`
Expected: FAIL — module not found

- [ ] **Step 3: Implement `server/src/activity-log.ts`**

```typescript
import { mkdir, appendFile, readFile } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import type { DailyLogEntry, ActivityType } from "@oficina/shared";

const DEFAULT_DATA_DIR = join(import.meta.dirname, "../data/activity");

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
  // Serialize writes to avoid interleaved JSONL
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
  const limited = recent.slice(-20); // Max 20 entries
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run activity-log`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/activity-log.ts server/tests/activity-log.test.ts
git commit -m "feat: add daily activity log module with JSONL persistence"
```

---

## Task 3: Johnny Workspace Server Module

**Files:**
- Create: `server/src/johnny-workspace.ts`
- Create: `server/tests/johnny-workspace.test.ts`

- [ ] **Step 1: Write failing tests**

Create `server/tests/johnny-workspace.test.ts`:

```typescript
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { addNote, getNotes, deleteNote, addReminder, getReminders, resolveReminder, addPendingDecision, getPendingDecisions, resolveDecision, addList, getLists, updateList, deleteList, getWorkspaceSummary } from "../src/johnny-workspace.js";
import { rm } from "fs/promises";
import { join } from "path";

const TEST_DIR = join(import.meta.dirname, "../.test-workspace");

describe("johnny-workspace", () => {
  beforeEach(async () => { await rm(TEST_DIR, { recursive: true, force: true }); });
  afterEach(async () => { await rm(TEST_DIR, { recursive: true, force: true }); });

  describe("notes", () => {
    it("adds and reads a note", async () => {
      const id = await addNote({ text: "test note", space: "ops" }, TEST_DIR);
      const notes = await getNotes({ space: "ops" }, TEST_DIR);
      expect(notes).toHaveLength(1);
      expect(notes[0].text).toBe("test note");
      expect(notes[0].id).toBe(id);
    });

    it("separates ops and user notes", async () => {
      await addNote({ text: "ops note", space: "ops" }, TEST_DIR);
      await addNote({ text: "user note", space: "user" }, TEST_DIR);
      expect(await getNotes({ space: "ops" }, TEST_DIR)).toHaveLength(1);
      expect(await getNotes({ space: "user" }, TEST_DIR)).toHaveLength(1);
      expect(await getNotes({}, TEST_DIR)).toHaveLength(2);
    });

    it("deletes a note", async () => {
      const id = await addNote({ text: "to delete", space: "user" }, TEST_DIR);
      await deleteNote({ id }, TEST_DIR);
      expect(await getNotes({ space: "user" }, TEST_DIR)).toHaveLength(0);
    });
  });

  describe("reminders", () => {
    it("adds and reads a reminder", async () => {
      await addReminder({ text: "remind me", triggerAt: "2026-03-25T09:00:00Z", space: "user" }, TEST_DIR);
      const reminders = await getReminders({ activeOnly: true }, TEST_DIR);
      expect(reminders).toHaveLength(1);
      expect(reminders[0].text).toBe("remind me");
    });

    it("resolves a reminder", async () => {
      const id = await addReminder({ text: "done", triggerAt: "2026-03-25T09:00:00Z", space: "ops" }, TEST_DIR);
      await resolveReminder({ id }, TEST_DIR);
      const active = await getReminders({ activeOnly: true }, TEST_DIR);
      expect(active).toHaveLength(0);
    });
  });

  describe("decisions", () => {
    it("adds and resolves a decision", async () => {
      const id = await addPendingDecision({ text: "choose approach", context: "VPN impl" }, TEST_DIR);
      expect(await getPendingDecisions(TEST_DIR)).toHaveLength(1);
      await resolveDecision({ id, resolution: "middleware approach" }, TEST_DIR);
      expect(await getPendingDecisions(TEST_DIR)).toHaveLength(0);
    });
  });

  describe("lists", () => {
    it("adds and reads a list", async () => {
      const id = await addList({ title: "Deploy steps", items: ["build", "test", "push"] }, TEST_DIR);
      const lists = await getLists(TEST_DIR);
      expect(lists).toHaveLength(1);
      expect(lists[0].items).toHaveLength(3);
    });

    it("updates list items", async () => {
      const id = await addList({ title: "TODO", items: ["a", "b"] }, TEST_DIR);
      await updateList({ id, items: [{ text: "a", done: true }, { text: "b", done: false }] }, TEST_DIR);
      const lists = await getLists(TEST_DIR);
      expect(lists[0].items[0].done).toBe(true);
    });
  });

  describe("workspace summary", () => {
    it("generates combined summary", async () => {
      await addNote({ text: "important", space: "ops" }, TEST_DIR);
      await addReminder({ text: "check", triggerAt: new Date().toISOString(), space: "user" }, TEST_DIR);
      await addPendingDecision({ text: "decide X" }, TEST_DIR);
      const summary = await getWorkspaceSummary(TEST_DIR);
      expect(summary).toContain("important");
      expect(summary).toContain("check");
      expect(summary).toContain("decide X");
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run johnny-workspace`
Expected: FAIL — module not found

- [ ] **Step 3: Implement `server/src/johnny-workspace.ts`**

Implement full CRUD with JSONL storage. Pattern: each function reads the full file, modifies in memory, rewrites the file. Uses the same async mutex pattern as activity-log for write safety.

Key functions:
- `addNote`, `getNotes`, `deleteNote`
- `addReminder`, `getReminders`, `resolveReminder`
- `addPendingDecision`, `getPendingDecisions`, `resolveDecision`
- `addList`, `getLists`, `updateList`, `deleteList`
- `getWorkspaceSummary` — reads all spaces and generates a compact text summary

All functions accept an optional `baseDir` param (defaults to `server/data/johnny/`) for testability.

IDs generated via `crypto.randomUUID().slice(0, 8)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run johnny-workspace`
Expected: All PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/johnny-workspace.ts server/tests/johnny-workspace.test.ts
git commit -m "feat: add johnny workspace module with notes, reminders, decisions, and lists"
```

---

## Task 4: MCP Tools Registration

**Files:**
- Modify: `server/src/mcp-tools.ts` (add tools at end, ~line 1020)

- [ ] **Step 1: Add activity log MCP tools**

Insert BEFORE the closing `]` of the `tools` array in `createOfficeMcpServer()` (around line 1017, before the `];` that closes the tools array — NOT after the function). Add:

```typescript
// ─── Activity Log Tools ─────────────────────
tool(
  "reportActivity",
  "Write an entry to the daily activity log. Called by agents when they complete work.",
  { actor: z.string().optional().describe("Agent ID, e.g. 'asana-pm'. Defaults to 'agent'"), summary: z.string().describe("1-2 line summary of what was done"), detail: z.any().optional(), status: z.enum(["success","partial","error"]).optional(), pending: z.array(z.string()).optional() },
  async (args) => {
    const { writeEntry } = await import("./activity-log.js");
    // Actor: the MCP server name provides context. For now, agent prompts include their agentType in the summary.
    // The actor field defaults to "agent" but the summary contains the specific agent name.
    const entry = await writeEntry({ actor: args.actor || "agent", type: "report", ...args });
    broadcast({ type: "activity:new-entry", entry } as any);
    return { content: [{ type: "text" as const, text: `Activity logged: ${args.summary}` }] };
  }
),
tool(
  "getActivityDigest",
  "Get a compact summary of recent office activity for context.",
  { hours: z.number().optional().describe("Hours to look back, default 8"), date: z.string().optional().describe("YYYY-MM-DD, default today") },
  async (args) => {
    const { generateDigest } = await import("./activity-log.js");
    const digest = await generateDigest(args.hours, args.date);
    return { content: [{ type: "text" as const, text: digest }] };
  }
),
tool(
  "getActivityLog",
  "Read the complete activity log for a given day.",
  { date: z.string().optional().describe("YYYY-MM-DD, default today") },
  async (args) => {
    const { readLog } = await import("./activity-log.js");
    const events = await readLog(args.date);
    return { content: [{ type: "text" as const, text: JSON.stringify(events, null, 2) }] };
  }
),
```

- [ ] **Step 2: Add Asana data MCP tool**

```typescript
// ─── Asana Data Tool ────────────────────────
tool(
  "setAsanaData",
  "Update the structured Asana dashboard data. Called by asana-pm after generating a report.",
  { data: z.any().describe("AsanaData JSON object with user, tasks, teamSummary, updatedAt") },
  async (args) => {
    // Store in a module-level variable (typed, not globalThis)
    // At the top of mcp-tools.ts, add: let asanaDataCache: AsanaData | null = null;
    // and: export function getAsanaDataCache() { return asanaDataCache; }
    asanaDataCache = args.data;
    broadcast({ type: "asana:data", payload: args.data } as any);
    return { content: [{ type: "text" as const, text: "Asana dashboard updated" }] };
  }
),
```

- [ ] **Step 3: Add Johnny workspace MCP tools**

```typescript
// ─── Johnny Workspace Tools ─────────────────
tool(
  "addNote",
  "Add a note to Johnny's workspace.",
  { text: z.string(), space: z.enum(["ops","user"]).describe("ops=automatic, user=dictated by user"), tags: z.array(z.string()).optional() },
  async (args) => {
    const ws = await import("./johnny-workspace.js");
    const id = await ws.addNote(args);
    broadcast({ type: "johnny:workspace-update", space: args.space, kind: "note" } as any);
    return { content: [{ type: "text" as const, text: `Note added (${id})` }] };
  }
),
tool(
  "addReminder",
  "Add a reminder to Johnny's workspace.",
  { text: z.string(), triggerAt: z.string().describe("ISO 8601 datetime for when to remind"), space: z.enum(["ops","user"]) },
  async (args) => {
    const ws = await import("./johnny-workspace.js");
    const id = await ws.addReminder(args);
    broadcast({ type: "johnny:workspace-update", space: args.space, kind: "reminder" } as any);
    return { content: [{ type: "text" as const, text: `Reminder set for ${args.triggerAt} (${id})` }] };
  }
),
tool(
  "addPendingDecision",
  "Record a pending decision that needs resolution.",
  { text: z.string(), context: z.string().optional() },
  async (args) => {
    const ws = await import("./johnny-workspace.js");
    const id = await ws.addPendingDecision(args);
    broadcast({ type: "johnny:workspace-update", space: "ops", kind: "decision" } as any);
    return { content: [{ type: "text" as const, text: `Decision recorded (${id})` }] };
  }
),
tool(
  "resolveDecision",
  "Mark a pending decision as resolved.",
  { id: z.string(), resolution: z.string() },
  async (args) => {
    const ws = await import("./johnny-workspace.js");
    await ws.resolveDecision(args);
    broadcast({ type: "johnny:workspace-update", space: "ops", kind: "decision" } as any);
    return { content: [{ type: "text" as const, text: "Decision resolved" }] };
  }
),
tool(
  "addList",
  "Create a new checklist/list for the user.",
  { title: z.string(), items: z.array(z.string()) },
  async (args) => {
    const ws = await import("./johnny-workspace.js");
    const id = await ws.addList(args);
    broadcast({ type: "johnny:workspace-update", space: "user", kind: "list" } as any);
    return { content: [{ type: "text" as const, text: `List "${args.title}" created (${id})` }] };
  }
),
tool(
  "getWorkspaceSummary",
  "Get a compact summary of Johnny's workspace (notes, reminders, decisions, lists).",
  {},
  async () => {
    const ws = await import("./johnny-workspace.js");
    const summary = await ws.getWorkspaceSummary();
    return { content: [{ type: "text" as const, text: summary }] };
  }
),
```

- [ ] **Step 4: Add remaining read/delete/update workspace MCP tools**

Also register these tools (same pattern as above):
- `getNotes` — params: `{ space?: "ops"|"user" }` → calls `ws.getNotes(args)`
- `deleteNote` — params: `{ id: string }` → calls `ws.deleteNote(args)`
- `getReminders` — params: `{ space?: "ops"|"user", activeOnly?: boolean }` → calls `ws.getReminders(args)`
- `resolveReminder` — params: `{ id: string }` → calls `ws.resolveReminder(args)`
- `getPendingDecisions` — no params → calls `ws.getPendingDecisions()`
- `getLists` — no params → calls `ws.getLists()`
- `updateList` — params: `{ id: string, items: Array<{text, done}> }` → calls `ws.updateList(args)`
- `deleteList` — params: `{ id: string }` → calls `ws.deleteList(args)`

All return `{ content: [{ type: "text", text: JSON.stringify(result) }] }`.

- [ ] **Step 5: Verify server compiles**

Run: `npx tsc --noEmit -p server/tsconfig.json`
Expected: No errors

- [ ] **Step 6: Commit**

```bash
git add server/src/mcp-tools.ts
git commit -m "feat: register activity log, asana data, and workspace MCP tools"
```

---

## Task 5: Agent Termination Logging

**Files:**
- Modify: `server/src/agent-process.ts` (lines 434-442 catch block, line 518 stopAgent)

- [ ] **Step 1: Add activity log write to the catch block in `runAgentQuery`**

In the catch block (~line 434), after existing error handling, add a call to `writeEntry` for error/abort cases. Import `writeEntry` at the top of the file.

```typescript
import { writeEntry } from "./activity-log.js";
```

In the catch block, before `handleAgentExit`:

```typescript
// Log agent termination to daily activity log
const wasAborted = err?.name === "AbortError" || session.abortController.signal.aborted;
await writeEntry({
  actor: "server",
  type: wasAborted ? "agent-cancelled" : "agent-error",
  summary: `${session.agentType} ${wasAborted ? "fue cancelado" : "falló"}: ${err?.message || "unknown error"}`,
  status: wasAborted ? "cancelled" : "error",
  originalPrompt: prompt.slice(0, 500),
  lastAction: session.lastToolCall || undefined,
}).catch(() => {}); // Don't fail the main flow if logging fails
```

- [ ] **Step 2: Add activity log write to `stopAgent`**

In `stopAgent()` (~line 518), before aborting:

```typescript
const session = agents.get(agentId);
if (session) {
  writeEntry({
    actor: "server",
    type: "agent-cancelled",
    summary: `${session.agentType} detenido manualmente`,
    status: "cancelled",
    originalPrompt: (session as any).originalPrompt?.slice(0, 500),
  }).catch(() => {});
}
```

- [ ] **Step 3: Track lastToolCall and originalPrompt on session**

In the `launchAgent` function, store the original prompt on the session object. In the PreToolUse hook, update `session.lastToolCall` with the tool name.

- [ ] **Step 4: Verify server compiles**

Run: `npx tsc --noEmit -p server/tsconfig.json`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add server/src/agent-process.ts
git commit -m "feat: log agent cancellations and errors to daily activity log"
```

---

## Task 6: Context Injection into Johnny (CLI)

**Files:**
- Modify: `server/src/cli.ts` (line 32, `buildSystemPrompt`)

- [ ] **Step 1: Import activity log and workspace modules**

```typescript
import { generateDigest, getPendingFromYesterday } from "./activity-log.js";
import { getWorkspaceSummary } from "./johnny-workspace.js";
```

- [ ] **Step 2: Make `buildSystemPrompt` async and inject context**

Change `function buildSystemPrompt(): string` to `async function buildSystemPrompt(): Promise<string>`.

At the end of the prompt string, append:

```typescript
const digest = await generateDigest(8);
const pending = await getPendingFromYesterday();
const workspace = await getWorkspaceSummary();

let contextBlock = "\n\n## Registro de hoy (resumen)\n" + digest;
if (pending.length > 0) {
  contextBlock += "\n\n## Pendientes de ayer\n" + pending.map(e => `- ${e.actor}: ${e.summary} [${e.status}]`).join("\n");
}
if (workspace && workspace !== "(vacio)") {
  contextBlock += "\n\n## Tu escritorio\n" + workspace;
}
```

Append `contextBlock` to the returned prompt string.

- [ ] **Step 3: Add periodic reminder check**

In `server/src/cli.ts` or `server/src/johnny-workspace.ts`, add a 5-minute interval that checks for due reminders:

```typescript
// Start reminder check interval (call this once at server startup or CLI init)
export function startReminderCheck(broadcastFn: (event: any) => void) {
  setInterval(async () => {
    const reminders = await getReminders({ activeOnly: true });
    const now = new Date().toISOString();
    for (const r of reminders) {
      if (r.triggerAt <= now && !r.resolved) {
        broadcastFn({ type: "johnny:reminder-due", reminder: r });
      }
    }
  }, 5 * 60 * 1000);
}
```

Call `startReminderCheck(broadcast)` when the CLI/server initializes.

- [ ] **Step 4: Update all callers of `buildSystemPrompt` to await it**

Search for calls to `buildSystemPrompt()` in cli.ts and make them `await buildSystemPrompt()`.

- [ ] **Step 4: Verify server compiles**

Run: `npx tsc --noEmit -p server/tsconfig.json`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add server/src/cli.ts
git commit -m "feat: inject activity digest and workspace summary into Johnny's context"
```

---

## Task 7: REST Endpoints

**Files:**
- Modify: `server/src/routes.ts` (~line 640)

- [ ] **Step 1: Add activity log endpoints**

```typescript
// ─── Activity Log Routes ────────────────────
router.get("/api/activity", async (_req, res) => {
  try {
    const { readLog } = await import("./activity-log.js");
    const date = (typeof _req.query.date === "string") ? _req.query.date : undefined;
    const events = await readLog(date);
    res.json({ events });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

router.get("/api/activity/digest", async (_req, res) => {
  const { generateDigest } = await import("./activity-log.js");
  const hours = Number(_req.query.hours) || 8;
  const digest = await generateDigest(hours);
  res.json({ digest });
});
```

- [ ] **Step 2: Add workspace endpoints**

```typescript
// ─── Johnny Workspace Routes ────────────────
router.get("/api/workspace/summary", async (_req, res) => {
  const ws = await import("./johnny-workspace.js");
  const summary = await ws.getWorkspaceSummary();
  res.json({ summary });
});

router.get("/api/workspace/notes", async (_req, res) => {
  const ws = await import("./johnny-workspace.js");
  const space = (typeof _req.query.space === "string") ? _req.query.space as "ops" | "user" : undefined;
  const notes = await ws.getNotes({ space });
  res.json({ notes });
});

router.get("/api/workspace/reminders", async (_req, res) => {
  const ws = await import("./johnny-workspace.js");
  const reminders = await ws.getReminders({ activeOnly: _req.query.active === "true" });
  res.json({ reminders });
});

router.get("/api/workspace/decisions", async (_req, res) => {
  const ws = await import("./johnny-workspace.js");
  const decisions = await ws.getPendingDecisions();
  res.json({ decisions });
});

router.get("/api/workspace/lists", async (_req, res) => {
  const ws = await import("./johnny-workspace.js");
  const lists = await ws.getLists();
  res.json({ lists });
});
```

- [ ] **Step 3: Add Asana task detail endpoint (direct API, no agent)**

```typescript
// ─── Asana Task Detail (direct API call) ────
router.get("/api/asana/task/:gid", async (req, res) => {
  try {
    const { resolveAsanaToken } = await import("./agent-process.js");
    const token = resolveAsanaToken();
    if (!token) { res.status(500).json({ error: "No Asana token configured" }); return; }

    const gid = req.params.gid;
    const headers = { Authorization: `Bearer ${token}` };
    const [taskRes, storiesRes, subtasksRes] = await Promise.all([
      fetch(`https://app.asana.com/api/1.0/tasks/${gid}?opt_fields=name,notes,assignee.name,due_on,memberships.section.name,memberships.project.name`, { headers }),
      fetch(`https://app.asana.com/api/1.0/tasks/${gid}/stories?opt_fields=text,created_by.name,created_at,type&limit=10`, { headers }),
      fetch(`https://app.asana.com/api/1.0/tasks/${gid}/subtasks?opt_fields=name,completed,assignee.name,due_on&limit=25`, { headers }),
    ]);

    if (!taskRes.ok) { res.status(taskRes.status).json({ error: "Asana API error" }); return; }

    const task = (await taskRes.json() as any).data;
    const stories = (await storiesRes.json() as any).data || [];
    const subtasksData = subtasksRes.ok ? ((await subtasksRes.json() as any).data || []) : [];
    const comments = stories.filter((s: any) => s.type === "comment").slice(-5).map((s: any) => ({
      gid: s.gid, text: s.text, createdBy: s.created_by?.name || "unknown", createdAt: s.created_at,
    }));
    const subtasks = subtasksData.map((s: any) => ({
      gid: s.gid, name: s.name, assignee: s.assignee?.name || "", assigneeGid: s.assignee?.gid || "",
      dueOn: s.due_on, project: "", section: "", urgency: "no_date" as const,
    }));

    res.json({ gid, notes: task.notes || "", subtasks, comments, loadedAt: Date.now() });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});
```

- [ ] **Step 4: Export `resolveAsanaToken` from agent-process.ts**

Add a small exported function to `agent-process.ts` that reads the Asana token from the project config (reusing `getBuiltInProjectConfig`):

```typescript
export function resolveAsanaToken(): string | null {
  const config = getBuiltInProjectConfig();
  return config.mcpServers?.asana?.env?.ASANA_ACCESS_TOKEN || null;
}
```

- [ ] **Step 5: Verify server compiles**

Run: `npx tsc --noEmit -p server/tsconfig.json`
Expected: No errors

- [ ] **Step 6: Commit**

```bash
git add server/src/routes.ts server/src/agent-process.ts
git commit -m "feat: add REST endpoints for activity log, workspace, and asana task detail"
```

---

## Task 8: Client Store + WebSocket Updates

**Files:**
- Modify: `client/src/store.ts` (lines 82, 212-214, 375)
- Modify: `client/src/ws-client.ts` (lines 329-332)

- [ ] **Step 1: Add new state to OfficeStore interface**

In `store.ts`, add after the existing asana fields (~line 214):

```typescript
// Asana structured data (replaces markdown report)
asanaData: import("@oficina/shared").AsanaData | null;
asanaTaskDetail: Record<string, import("@oficina/shared").AsanaTaskDetail>;
asanaActiveView: "dashboard" | "detail" | "log";
asanaSelectedTask: string | null;
setAsanaData: (data: import("@oficina/shared").AsanaData) => void;
setAsanaTaskDetail: (gid: string, detail: import("@oficina/shared").AsanaTaskDetail) => void;
setAsanaActiveView: (view: "dashboard" | "detail" | "log") => void;
setAsanaSelectedTask: (gid: string | null) => void;

// Activity log (for UI timeline)
activityLog: import("@oficina/shared").DailyLogEntry[];
addActivityEntry: (entry: import("@oficina/shared").DailyLogEntry) => void;
setActivityLog: (entries: import("@oficina/shared").DailyLogEntry[]) => void;
```

- [ ] **Step 2: Add initial state and setters**

In the `create` call (~line 375), add alongside existing asana fields:

```typescript
asanaData: null,
asanaTaskDetail: {},
asanaActiveView: "dashboard",
asanaSelectedTask: null,
setAsanaData: (data) => set({ asanaData: data }),
setAsanaTaskDetail: (gid, detail) => set((s) => ({ asanaTaskDetail: { ...s.asanaTaskDetail, [gid]: detail } })),
setAsanaActiveView: (view) => set({ asanaActiveView: view }),
setAsanaSelectedTask: (gid) => set({ asanaSelectedTask: gid }),

activityLog: [],
addActivityEntry: (entry) => set((s) => ({ activityLog: [...s.activityLog, entry] })),
setActivityLog: (entries) => set({ activityLog: entries }),
```

- [ ] **Step 3: Handle new WebSocket events in `ws-client.ts`**

Add new cases in the WebSocket message handler, near the existing asana-pm capture (~line 332):

```typescript
case "asana:data": {
  store.setAsanaData(data.payload);
  break;
}
case "activity:new-entry": {
  store.addActivityEntry(data.entry);
  break;
}
case "johnny:workspace-update": {
  // Trigger a re-fetch of workspace data if a panel is open
  // (workspace data is fetched via REST, not pushed)
  break;
}
```

- [ ] **Step 4: Verify client compiles**

Run: `npx tsc --noEmit -p client/tsconfig.json`
Expected: No errors (or only pre-existing warnings)

- [ ] **Step 5: Commit**

```bash
git add client/src/store.ts client/src/ws-client.ts
git commit -m "feat: add asana data, activity log, and workspace state to client store"
```

---

## Task 9: Asana Panel — Dashboard View

**Files:**
- Create: `client/src/components/AsanaDashboard.tsx`
- Modify: `client/src/components/AsanaPanel.tsx`

- [ ] **Step 1: Create `AsanaDashboard.tsx`**

Dashboard component that reads `asanaData` from store and renders:
- Header with counters (pendientes, vencidas, hoy) using Lucide icons (AlertCircle, Clock, CheckCircle)
- Task cards grouped by urgency, each clickable (calls `setAsanaSelectedTask(gid)` + `setAsanaActiveView("detail")`)
- Collapsable team summary table
- Footer with timestamp and "Actualizar" button (calls `/api/agents/launch` with `{agentType: "asana-pm", prompt: "Actualiza el estado de Asana..."}`)

Follow existing panel patterns: CSS variables, flexbox, theme-aware.

- [ ] **Step 2: Rewrite `AsanaPanel.tsx` as view router**

```typescript
import { useOfficeStore } from "../store";
import { AsanaDashboard } from "./AsanaDashboard";
import { AsanaTaskDetail } from "./AsanaTaskDetail";
import { AsanaLog } from "./AsanaLog";
import { ClipboardList, LayoutDashboard, FileText, History } from "lucide-react";

export function AsanaPanel() {
  const activeView = useOfficeStore((s) => s.asanaActiveView);
  const setView = useOfficeStore((s) => s.setAsanaActiveView);
  const asanaData = useOfficeStore((s) => s.asanaData);
  const report = useOfficeStore((s) => s.asanaLastReport);

  // Show empty state if no data at all
  if (!asanaData && !report) {
    return <EmptyState />;
  }

  // Backward compat: if only old markdown report exists (no structured data yet),
  // render it as before with ReactMarkdown. This path is used until asana-pm
  // is updated to call setAsanaData.
  if (!asanaData && report) {
    return <MarkdownFallback report={report} />;
  }

  return (
    <div style={containerStyle}>
      <div style={tabBarStyle}>
        <TabBtn active={activeView === "dashboard"} onClick={() => setView("dashboard")} icon={<LayoutDashboard size={14} />} label="Dashboard" />
        <TabBtn active={activeView === "detail"} onClick={() => setView("detail")} icon={<FileText size={14} />} label="Detalle" />
        <TabBtn active={activeView === "log"} onClick={() => setView("log")} icon={<History size={14} />} label="Registro" />
      </div>
      <div style={contentStyle}>
        {activeView === "dashboard" && <AsanaDashboard />}
        {activeView === "detail" && <AsanaTaskDetail />}
        {activeView === "log" && <AsanaLog />}
      </div>
    </div>
  );
}
```

Follow existing tab button pattern from MonitorPanel (~line 49-70).

- [ ] **Step 3: Verify it renders**

Run: `npm run dev` and check the Asana tab (Ctrl+7). If no data, empty state should show. If there's a markdown report from before, it should still render (backwards compat).

- [ ] **Step 4: Commit**

```bash
git add client/src/components/AsanaDashboard.tsx client/src/components/AsanaPanel.tsx
git commit -m "feat: interactive Asana dashboard with urgency grouping and team summary"
```

---

## Task 10: Asana Panel — Task Detail + Log Views

**Files:**
- Create: `client/src/components/AsanaTaskDetail.tsx`
- Create: `client/src/components/AsanaLog.tsx`

- [ ] **Step 1: Create `AsanaTaskDetail.tsx`**

Component that:
- Reads `asanaSelectedTask` from store
- If null, shows "Selecciona una tarea del dashboard"
- If set, fetches detail from `GET /api/asana/task/:gid` (with cache in `asanaTaskDetail`)
- Renders: breadcrumb, task info (name, project, section, assignee, due), notes, comments
- "Analizar con equipo" button → sends message to main chat via `POST /api/cli/send`
- "Volver" button → `setAsanaActiveView("dashboard")`

Follow IssuesPanel expandable + lazy-loading pattern.

- [ ] **Step 2: Create `AsanaLog.tsx`**

Component that:
- Reads `activityLog` from store, filters by `actor === "asana-pm"`
- On mount, fetches full log from `GET /api/activity` and calls `setActivityLog`
- Renders timeline: each entry as a row with timestamp, summary, status badge
- Status colors: success=green, partial=yellow, cancelled/error=red (use CSS variables)

- [ ] **Step 3: Verify both views render**

Run: `npm run dev`, navigate to Asana tab, click through views.

- [ ] **Step 4: Commit**

```bash
git add client/src/components/AsanaTaskDetail.tsx client/src/components/AsanaLog.tsx
git commit -m "feat: add Asana task detail and Niobe activity log views"
```

---

## Task 11: Monitor Panel — Activity Timeline + Johnny Workspace

**Files:**
- Create: `client/src/components/ActivityTimeline.tsx`
- Create: `client/src/components/JohnnyWorkspace.tsx`
- Modify: `client/src/components/MonitorPanel.tsx` (line 7)

- [ ] **Step 1: Create `ActivityTimeline.tsx`**

Component that:
- Fetches from `GET /api/activity` on mount
- Renders chronological timeline of ALL office activity (not filtered by agent)
- Each entry: time, actor (with icon/color per agent), summary, status badge
- Auto-scrolls to bottom (latest entries)
- Updates in real-time via `activityLog` store (WebSocket pushes)

- [ ] **Step 2: Create `JohnnyWorkspace.tsx`**

Component with inner tabs: Notas | Recordatorios | Decisiones | Listas
- Fetches from respective REST endpoints
- Each item shows badge "auto" (ops) or "usuario" (user) with distinct colors
- Reminders past `triggerAt` shown highlighted
- Decisions show days open
- Read-only view (actions go through chat)

- [ ] **Step 3: Add new tabs to `MonitorPanel.tsx`**

Update the MonitorTab type (line 7):
```typescript
type MonitorTab = "agentes" | "directorio" | "memoria" | "registro" | "escritorio";
```

Add tab buttons and conditional rendering following existing pattern.

- [ ] **Step 4: Verify rendering**

Run: `npm run dev`, check Monitor tab for new sub-tabs.

- [ ] **Step 5: Commit**

```bash
git add client/src/components/ActivityTimeline.tsx client/src/components/JohnnyWorkspace.tsx client/src/components/MonitorPanel.tsx
git commit -m "feat: add activity timeline and johnny workspace views to monitor panel"
```

---

## Task 12: Update asana-pm Agent Prompt

**Files:**
- Modify: `server/src/built-in-agents/asana-pm.md`

- [ ] **Step 1: Add output instructions to `asana-pm.md`**

Append at the end of the file:

```markdown
## Output: Structured Data

After generating your text report, you MUST call these two office MCP tools:

1. **setAsanaData** — Send structured JSON with all task data:
```json
{
  "data": {
    "user": { "name": "...", "gid": "..." },
    "tasks": [
      { "gid": "...", "name": "...", "project": "...", "section": "...", "assignee": "...", "assigneeGid": "...", "dueOn": "...", "urgency": "overdue|this_week|on_time|no_date" }
    ],
    "teamSummary": [
      { "name": "...", "total": 5, "overdue": 2 }
    ],
    "updatedAt": 1711267200000
  }
}
```

2. **reportActivity** — Log what you did:
```json
{
  "summary": "Actualizo estado Asana: 16 tareas pendientes de Daniel, 6 vencidas",
  "status": "success"
}
```

Both tools are available via the "oficina-pixelart" MCP server. Call them AFTER your text response.
```

- [ ] **Step 2: Commit**

```bash
git add server/src/built-in-agents/asana-pm.md
git commit -m "feat: instruct asana-pm to emit structured data and activity log entries"
```

---

## Task 13: Integration Test

- [ ] **Step 1: Build all packages**

Run: `npm run build`
Expected: No errors

- [ ] **Step 2: Run all tests**

Run: `npm test -w server -- --run`
Expected: All pass (including new activity-log and johnny-workspace tests)

- [ ] **Step 3: Manual smoke test**

1. Start server: `npm run dev`
2. Connect to a project
3. Open Asana tab (Ctrl+7) — should show empty state
4. In chat, ask "actualiza el estado de Asana"
5. Verify: Asana dashboard populates with structured cards
6. Click a task → detail view loads
7. Check Monitor tab → "Registro" shows the activity entry
8. Check Monitor tab → "Escritorio" shows empty workspace
9. In chat, ask "anotame que debemos implementar tutorial de onboarding"
10. Check Monitor → Escritorio → should show the note

- [ ] **Step 4: Final commit**

```bash
git add -A
git commit -m "feat: complete activity log, asana tab, and johnny workspace integration"
```
