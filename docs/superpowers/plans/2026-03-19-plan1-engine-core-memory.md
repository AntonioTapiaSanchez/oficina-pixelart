# Plan 1: Engine Core + Project Memory — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the engine module foundation and project memory system — CRUD for memory files, injection into agent prompts, supervised learning extraction with UI for review.

**Architecture:** New `server/src/engine/` module with memory-manager, learning-extractor, and memory-injector. Integrates with existing `agent-process.ts` via `systemPrompt.append`. Client gets MemoryPanel and LearningReview components. All memory lives in `.claude/oficina/memory/` inside the connected project.

**Tech Stack:** TypeScript, Express routes, Zustand store slices, WebSocket events, Claude Agent SDK (query for extraction), YAML/Markdown file I/O.

**Spec:** `docs/superpowers/specs/2026-03-19-oficina-completa-design.md` — Sections 1, 3, 5, 6.5

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `server/src/engine/index.ts` | Public API exports for the engine module |
| `server/src/engine/memory-manager.ts` | CRUD for `.claude/oficina/memory/` files (project.md, decisions.md, preferences.md, agents/*.md) |
| `server/src/engine/memory-injector.ts` | Builds the memory block string for systemPrompt.append, handles token budget (4000 token cap) |
| `server/src/engine/learning-extractor.ts` | Post-session extraction: takes conversation history + current memory, proposes new entries via haiku |
| `server/src/engine/types.ts` | Engine-specific types (MemoryFile, LearningProposal, MemoryBudget) |
| `server/tests/engine/memory-manager.test.ts` | Tests for memory CRUD |
| `server/tests/engine/memory-injector.test.ts` | Tests for memory injection and budget truncation |
| `server/tests/engine/learning-extractor.test.ts` | Tests for learning extraction |
| `shared/src/memory-types.ts` | Shared types for memory (used by both server and client) |
| `client/src/components/MemoryPanel.tsx` | UI to view/edit project memory organized by file |
| `client/src/components/LearningReview.tsx` | Cards to approve/edit/discard learning proposals |

### Modified Files

| File | Changes |
|------|---------|
| `server/src/agent-process.ts` | Import memory-injector, call `buildMemoryBlock()` and append to systemPrompt |
| `server/src/routes.ts` | Add memory routes (GET/PUT /api/memory, GET/POST /api/memory/pending) |
| `server/src/mcp-tools.ts` | Add `getProjectMemory()` and `proposeMemory()` tools |
| `client/src/store.ts` | Add memory slice (memoryFiles, pendingLearnings, actions) |
| `client/src/ws-client.ts` | Add handlers for `memory:learning-ready` and `memory:updated` events |
| `client/src/components/MainPanel.tsx` | Add "Memoria" tab |
| `shared/src/types.ts` | Add memory-related WSEvent variants |

---

### Task 1: Shared Memory Types

**Files:**
- Create: `shared/src/memory-types.ts`

- [ ] **Step 1: Create shared memory types file**

```typescript
// shared/src/memory-types.ts

export type MemoryCategory = "project" | "decisions" | "preferences" | "agent";

export interface MemoryFile {
  category: MemoryCategory;
  filename: string;       // e.g. "project.md", "agents/flow-analyzer.md"
  content: string;
  updatedAt: string;      // ISO timestamp
}

export interface LearningProposal {
  id: string;             // unique ID (nanoid)
  agentId: string;        // which agent proposed this
  agentName: string;
  category: MemoryCategory;
  targetFile: string;     // e.g. "project.md" or "agents/flow-analyzer.md"
  content: string;        // the proposed text to add
  createdAt: string;
  sessionPrompt: string;  // what the agent was working on (context)
}

export interface MemoryState {
  files: MemoryFile[];
  pending: LearningProposal[];
}
```

- [ ] **Step 2: Export from shared index**

In `shared/src/index.ts`, add:
```typescript
export * from "./memory-types.js";
```

- [ ] **Step 3: Build shared package**

Run: `npm run build -w shared`
Expected: Build succeeds with no errors.

- [ ] **Step 4: Commit**

```bash
git add shared/src/memory-types.ts shared/src/index.ts
git commit -m "feat: add shared memory types for engine"
```

---

### Task 2: Memory Manager — CRUD

**Files:**
- Create: `server/src/engine/index.ts`
- Create: `server/src/engine/memory-manager.ts`
- Create: `server/tests/engine/memory-manager.test.ts`

- [ ] **Step 1: Write failing tests for memory-manager**

```typescript
// server/tests/engine/memory-manager.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import {
  initMemory,
  readMemoryFile,
  writeMemoryFile,
  listMemoryFiles,
  appendToMemoryFile,
  readAgentMemory,
  writeAgentMemory,
} from "../../src/engine/memory-manager.js";

describe("memory-manager", () => {
  let projectPath: string;

  beforeEach(async () => {
    projectPath = await mkdtemp(join(tmpdir(), "oficina-test-"));
  });

  afterEach(async () => {
    await rm(projectPath, { recursive: true, force: true });
  });

  it("initMemory creates the directory structure and default files", async () => {
    await initMemory(projectPath);
    const files = await listMemoryFiles(projectPath);
    expect(files.map((f) => f.filename)).toContain("project.md");
    expect(files.map((f) => f.filename)).toContain("decisions.md");
    expect(files.map((f) => f.filename)).toContain("preferences.md");
  });

  it("readMemoryFile returns content of a memory file", async () => {
    await initMemory(projectPath);
    const file = await readMemoryFile(projectPath, "project.md");
    expect(file).not.toBeNull();
    expect(file!.category).toBe("project");
    expect(file!.content).toContain("# Project Memory");
  });

  it("writeMemoryFile replaces file content", async () => {
    await initMemory(projectPath);
    await writeMemoryFile(projectPath, "project.md", "# Updated\nNew content");
    const file = await readMemoryFile(projectPath, "project.md");
    expect(file!.content).toBe("# Updated\nNew content");
  });

  it("appendToMemoryFile adds content at the end", async () => {
    await initMemory(projectPath);
    await appendToMemoryFile(projectPath, "decisions.md", "- Chose PostgreSQL over MongoDB");
    const file = await readMemoryFile(projectPath, "decisions.md");
    expect(file!.content).toContain("- Chose PostgreSQL over MongoDB");
  });

  it("readAgentMemory returns null for nonexistent agent", async () => {
    await initMemory(projectPath);
    const mem = await readAgentMemory(projectPath, "nonexistent");
    expect(mem).toBeNull();
  });

  it("writeAgentMemory creates agent memory file", async () => {
    await initMemory(projectPath);
    await writeAgentMemory(projectPath, "flow-analyzer", "Learned about auth module structure");
    const mem = await readAgentMemory(projectPath, "flow-analyzer");
    expect(mem).not.toBeNull();
    expect(mem!.content).toContain("auth module structure");
    expect(mem!.category).toBe("agent");
  });

  it("listMemoryFiles includes agent files", async () => {
    await initMemory(projectPath);
    await writeAgentMemory(projectPath, "test-runner", "Some knowledge");
    const files = await listMemoryFiles(projectPath);
    const agentFile = files.find((f) => f.filename === "agents/test-runner.md");
    expect(agentFile).toBeDefined();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/memory-manager.test.ts`
Expected: FAIL — cannot find module `../../src/engine/memory-manager.js`

- [ ] **Step 3: Implement memory-manager**

```typescript
// server/src/engine/memory-manager.ts
import { readFile, writeFile, mkdir, readdir, access } from "fs/promises";
import { join, basename } from "path";
import type { MemoryFile, MemoryCategory } from "@oficina/shared";

const MEMORY_DIR = ".claude/oficina/memory";
const AGENTS_DIR = "agents";

const GLOBAL_FILES: Array<{ filename: string; category: MemoryCategory; header: string }> = [
  { filename: "project.md", category: "project", header: "# Project Memory\n\n" },
  { filename: "decisions.md", category: "decisions", header: "# Architectural Decisions\n\n" },
  { filename: "preferences.md", category: "preferences", header: "# User Preferences\n\n" },
];

function memoryPath(projectPath: string): string {
  return join(projectPath, MEMORY_DIR);
}

function agentsPath(projectPath: string): string {
  return join(memoryPath(projectPath), AGENTS_DIR);
}

async function ensureDir(dir: string): Promise<void> {
  try {
    await access(dir);
  } catch {
    await mkdir(dir, { recursive: true });
  }
}

export async function initMemory(projectPath: string): Promise<void> {
  const dir = memoryPath(projectPath);
  await ensureDir(dir);
  await ensureDir(agentsPath(projectPath));

  for (const { filename, header } of GLOBAL_FILES) {
    const filePath = join(dir, filename);
    try {
      await access(filePath);
    } catch {
      await writeFile(filePath, header, "utf-8");
    }
  }
}

export async function readMemoryFile(
  projectPath: string,
  filename: string,
): Promise<MemoryFile | null> {
  try {
    const filePath = join(memoryPath(projectPath), filename);
    const content = await readFile(filePath, "utf-8");
    const category = categoryFromFilename(filename);
    return {
      category,
      filename,
      content,
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function writeMemoryFile(
  projectPath: string,
  filename: string,
  content: string,
): Promise<void> {
  const filePath = join(memoryPath(projectPath), filename);
  await writeFile(filePath, content, "utf-8");
}

export async function appendToMemoryFile(
  projectPath: string,
  filename: string,
  content: string,
): Promise<void> {
  const filePath = join(memoryPath(projectPath), filename);
  let existing = "";
  try {
    existing = await readFile(filePath, "utf-8");
  } catch {
    // file doesn't exist yet, will be created
  }
  const separator = existing.endsWith("\n") || existing === "" ? "" : "\n";
  await writeFile(filePath, existing + separator + content + "\n", "utf-8");
}

export async function readAgentMemory(
  projectPath: string,
  agentId: string,
): Promise<MemoryFile | null> {
  return readMemoryFile(projectPath, `${AGENTS_DIR}/${agentId}.md`);
}

export async function writeAgentMemory(
  projectPath: string,
  agentId: string,
  content: string,
): Promise<void> {
  await ensureDir(agentsPath(projectPath));
  const filename = `${AGENTS_DIR}/${agentId}.md`;
  await writeMemoryFile(projectPath, filename, `# Agent Memory: ${agentId}\n\n${content}\n`);
}

export async function listMemoryFiles(projectPath: string): Promise<MemoryFile[]> {
  const files: MemoryFile[] = [];
  const dir = memoryPath(projectPath);

  try {
    // Read global files
    const globalEntries = await readdir(dir);
    for (const entry of globalEntries) {
      if (entry.endsWith(".md")) {
        const file = await readMemoryFile(projectPath, entry);
        if (file) files.push(file);
      }
    }

    // Read agent files
    try {
      const agentEntries = await readdir(agentsPath(projectPath));
      for (const entry of agentEntries) {
        if (entry.endsWith(".md")) {
          const file = await readMemoryFile(projectPath, `${AGENTS_DIR}/${entry}`);
          if (file) files.push(file);
        }
      }
    } catch {
      // agents dir may not exist yet
    }
  } catch {
    // memory dir may not exist yet
  }

  return files;
}

function categoryFromFilename(filename: string): MemoryCategory {
  if (filename.startsWith(AGENTS_DIR + "/")) return "agent";
  const base = basename(filename, ".md");
  const match = GLOBAL_FILES.find((f) => f.filename === filename);
  return match ? match.category : "project";
}
```

- [ ] **Step 4: Create engine index**

```typescript
// server/src/engine/index.ts
export * from "./memory-manager.js";
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test -w server -- --run server/tests/engine/memory-manager.test.ts`
Expected: All 7 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add server/src/engine/index.ts server/src/engine/memory-manager.ts server/tests/engine/memory-manager.test.ts
git commit -m "feat: implement memory-manager with CRUD for project memory files"
```

---

### Task 3: Memory Injector

**Files:**
- Create: `server/src/engine/memory-injector.ts`
- Create: `server/tests/engine/memory-injector.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// server/tests/engine/memory-injector.test.ts
import { describe, it, expect } from "vitest";
import { buildMemoryBlock } from "../../src/engine/memory-injector.js";
import type { MemoryFile } from "@oficina/shared";

describe("memory-injector", () => {
  it("builds a block with all memory sections", () => {
    const files: MemoryFile[] = [
      { category: "project", filename: "project.md", content: "Uses React 19", updatedAt: "" },
      { category: "decisions", filename: "decisions.md", content: "Chose Zustand", updatedAt: "" },
      { category: "preferences", filename: "preferences.md", content: "No semicolons", updatedAt: "" },
    ];
    const agentMemory: MemoryFile = {
      category: "agent",
      filename: "agents/test-runner.md",
      content: "Tests live in __tests__/",
      updatedAt: "",
    };

    const block = buildMemoryBlock(files, agentMemory);
    expect(block).toContain("## Project Memory");
    expect(block).toContain("Uses React 19");
    expect(block).toContain("## Architectural Decisions");
    expect(block).toContain("Chose Zustand");
    expect(block).toContain("## User Preferences");
    expect(block).toContain("No semicolons");
    expect(block).toContain("## Your Memory (test-runner)");
    expect(block).toContain("Tests live in __tests__/");
  });

  it("handles missing agent memory", () => {
    const files: MemoryFile[] = [
      { category: "project", filename: "project.md", content: "Uses React", updatedAt: "" },
    ];
    const block = buildMemoryBlock(files, null);
    expect(block).toContain("Uses React");
    expect(block).not.toContain("Your Memory");
  });

  it("truncates when total exceeds budget", () => {
    const longContent = "A".repeat(5000);
    const files: MemoryFile[] = [
      { category: "project", filename: "project.md", content: longContent, updatedAt: "" },
      { category: "preferences", filename: "preferences.md", content: "Important pref", updatedAt: "" },
    ];
    const agentMemory: MemoryFile = {
      category: "agent",
      filename: "agents/x.md",
      content: "Agent knows things",
      updatedAt: "",
    };

    const block = buildMemoryBlock(files, agentMemory);
    // Agent memory has highest priority, should be fully present
    expect(block).toContain("Agent knows things");
    // Preferences second priority
    expect(block).toContain("Important pref");
    // Project content should be truncated
    expect(block.length).toBeLessThan(longContent.length);
  });

  it("returns empty string when no memory exists", () => {
    const block = buildMemoryBlock([], null);
    expect(block).toBe("");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/memory-injector.test.ts`
Expected: FAIL — cannot find module

- [ ] **Step 3: Implement memory-injector**

```typescript
// server/src/engine/memory-injector.ts
import type { MemoryFile } from "@oficina/shared";
import { basename } from "path";

// Rough token estimate: ~4 chars per token
const MAX_BUDGET_CHARS = 16000; // ~4000 tokens

interface MemorySection {
  header: string;
  content: string;
  priority: number; // lower = higher priority
}

export function buildMemoryBlock(
  globalFiles: MemoryFile[],
  agentMemory: MemoryFile | null,
): string {
  if (globalFiles.length === 0 && !agentMemory) return "";

  const sections: MemorySection[] = [];

  // Agent memory — highest priority (1)
  if (agentMemory) {
    const agentId = basename(agentMemory.filename, ".md");
    sections.push({
      header: `## Your Memory (${agentId})`,
      content: agentMemory.content,
      priority: 1,
    });
  }

  // Preferences — priority 2
  const prefs = globalFiles.find((f) => f.category === "preferences");
  if (prefs && prefs.content.trim()) {
    sections.push({
      header: "## User Preferences",
      content: prefs.content,
      priority: 2,
    });
  }

  // Decisions — priority 3
  const decisions = globalFiles.find((f) => f.category === "decisions");
  if (decisions && decisions.content.trim()) {
    sections.push({
      header: "## Architectural Decisions",
      content: decisions.content,
      priority: 3,
    });
  }

  // Project context — priority 4 (lowest)
  const project = globalFiles.find((f) => f.category === "project");
  if (project && project.content.trim()) {
    sections.push({
      header: "## Project Memory",
      content: project.content,
      priority: 4,
    });
  }

  if (sections.length === 0) return "";

  // Sort by priority (highest first)
  sections.sort((a, b) => a.priority - b.priority);

  // Build block with budget enforcement
  let totalChars = 0;
  const included: string[] = [];

  for (const section of sections) {
    const sectionText = `${section.header}\n${section.content}`;
    if (totalChars + sectionText.length <= MAX_BUDGET_CHARS) {
      included.push(sectionText);
      totalChars += sectionText.length;
    } else {
      // Truncate this section to fit remaining budget
      const remaining = MAX_BUDGET_CHARS - totalChars;
      if (remaining > 100) {
        const truncated = section.content.slice(0, remaining - section.header.length - 20);
        const lastNewline = truncated.lastIndexOf("\n");
        const cleanTruncated = lastNewline > 0 ? truncated.slice(0, lastNewline) : truncated;
        included.push(`${section.header}\n${cleanTruncated}\n[...truncated]`);
      }
      break; // No room for more sections
    }
  }

  return included.join("\n\n");
}
```

- [ ] **Step 4: Export from engine index**

Add to `server/src/engine/index.ts`:
```typescript
export * from "./memory-injector.js";
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test -w server -- --run server/tests/engine/memory-injector.test.ts`
Expected: All 4 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add server/src/engine/memory-injector.ts server/tests/engine/memory-injector.test.ts server/src/engine/index.ts
git commit -m "feat: implement memory-injector with token budget truncation"
```

---

### Task 4: Integrate Memory Injection into Agent Process

**Files:**
- Modify: `server/src/agent-process.ts` (lines ~160-175, systemPrompt section)

- [ ] **Step 1: Add memory imports to agent-process.ts**

At the top of `server/src/agent-process.ts`, add after existing imports:
```typescript
import { initMemory, readMemoryFile, readAgentMemory, listMemoryFiles } from "./engine/index.js";
import { buildMemoryBlock } from "./engine/memory-injector.js";
```

- [ ] **Step 2: Build memory block before query call**

In the `launchAgent` function, before the `query()` call (around line 158), add:
```typescript
// Build memory block for this agent
const state = getState();
let memoryAppend = "";
if (state) {
  await initMemory(state.path);
  const globalFiles = await listMemoryFiles(state.path);
  const agentMem = await readAgentMemory(state.path, session.agentType);
  const globalOnly = globalFiles.filter((f) => f.category !== "agent");
  memoryAppend = buildMemoryBlock(globalOnly, agentMem);
}
```

- [ ] **Step 3: Append memory to systemPrompt**

Modify the systemPrompt.append in the query options (around line 165) from:
```typescript
systemPrompt: { type: "preset" as const, preset: "claude_code" as const, append: OUTPUT_FORMAT_WRAPPER },
```
To:
```typescript
systemPrompt: {
  type: "preset" as const,
  preset: "claude_code" as const,
  append: memoryAppend ? `${memoryAppend}\n\n${OUTPUT_FORMAT_WRAPPER}` : OUTPUT_FORMAT_WRAPPER,
},
```

- [ ] **Step 4: Verify build passes**

Run: `npm run build -w server`
Expected: Build succeeds.

- [ ] **Step 5: Commit**

```bash
git add server/src/agent-process.ts
git commit -m "feat: inject project memory into agent systemPrompt"
```

---

### Task 5: Learning Extractor

**Files:**
- Create: `server/src/engine/learning-extractor.ts`
- Create: `server/tests/engine/learning-extractor.test.ts`

- [ ] **Step 1: Write failing tests**

```typescript
// server/tests/engine/learning-extractor.test.ts
import { describe, it, expect } from "vitest";
import {
  parseExtractionResponse,
  buildExtractionPrompt,
} from "../../src/engine/learning-extractor.js";

describe("learning-extractor", () => {
  describe("buildExtractionPrompt", () => {
    it("includes conversation summary and existing memory", () => {
      const prompt = buildExtractionPrompt(
        "flow-analyzer",
        "Analyzed the auth module",
        [{ role: "user", content: "Analyze auth" }, { role: "assistant", content: "The auth module uses JWT..." }],
        "# Project Memory\nUses React 19",
      );
      expect(prompt).toContain("flow-analyzer");
      expect(prompt).toContain("auth");
      expect(prompt).toContain("Uses React 19");
    });
  });

  describe("parseExtractionResponse", () => {
    it("parses JSON array of proposals from response", () => {
      const response = JSON.stringify([
        { category: "project", content: "Uses JWT for authentication" },
        { category: "agent", content: "Auth module is in src/auth/" },
      ]);
      const proposals = parseExtractionResponse(response, "flow-analyzer", "Flow Analyzer", "Analyze auth");
      expect(proposals).toHaveLength(2);
      expect(proposals[0].category).toBe("project");
      expect(proposals[0].targetFile).toBe("project.md");
      expect(proposals[0].content).toBe("Uses JWT for authentication");
      expect(proposals[1].category).toBe("agent");
      expect(proposals[1].targetFile).toBe("agents/flow-analyzer.md");
    });

    it("returns empty array for invalid JSON", () => {
      const proposals = parseExtractionResponse("not json", "a", "A", "p");
      expect(proposals).toEqual([]);
    });

    it("returns empty array for empty array response", () => {
      const proposals = parseExtractionResponse("[]", "a", "A", "p");
      expect(proposals).toEqual([]);
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/learning-extractor.test.ts`
Expected: FAIL — cannot find module

- [ ] **Step 3: Implement learning-extractor**

```typescript
// server/src/engine/learning-extractor.ts
import type { LearningProposal, MemoryCategory } from "@oficina/shared";
import { randomBytes } from "crypto";

function generateId(): string {
  return randomBytes(6).toString("hex");
}

const CATEGORY_TO_FILE: Record<MemoryCategory, string> = {
  project: "project.md",
  decisions: "decisions.md",
  preferences: "preferences.md",
  agent: "", // handled separately
};

export function buildExtractionPrompt(
  agentId: string,
  sessionPrompt: string,
  messages: Array<{ role: string; content: string }>,
  existingMemory: string,
): string {
  // Take last 20 messages to keep context manageable
  const recentMessages = messages.slice(-20);
  const conversationSummary = recentMessages
    .map((m) => `[${m.role}]: ${m.content.slice(0, 500)}`)
    .join("\n");

  return `You are a knowledge extraction assistant. Analyze this conversation from agent "${agentId}" and identify NEW knowledge worth remembering for future sessions.

## Session Prompt
${sessionPrompt}

## Conversation (last messages)
${conversationSummary}

## Existing Memory (do NOT duplicate)
${existingMemory || "(empty)"}

## Instructions
Extract ONLY genuinely new and useful knowledge. Categorize each finding:
- "project": Technical facts about the project (stack, architecture, conventions)
- "decisions": Architectural decisions with rationale
- "preferences": User's coding style preferences
- "agent": Knowledge specific to this agent's domain

Return a JSON array. Each item: { "category": "project|decisions|preferences|agent", "content": "the knowledge" }
Return [] if nothing new was learned.
IMPORTANT: Return ONLY the JSON array, no other text.`;
}

export function parseExtractionResponse(
  response: string,
  agentId: string,
  agentName: string,
  sessionPrompt: string,
): LearningProposal[] {
  try {
    // Try to find JSON array in the response
    const jsonMatch = response.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return [];

    const parsed = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(parsed) || parsed.length === 0) return [];

    return parsed
      .filter((item: any) => item.category && item.content)
      .map((item: any) => ({
        id: generateId(),
        agentId,
        agentName,
        category: item.category as MemoryCategory,
        targetFile:
          item.category === "agent"
            ? `agents/${agentId}.md`
            : CATEGORY_TO_FILE[item.category as MemoryCategory] || "project.md",
        content: item.content,
        createdAt: new Date().toISOString(),
        sessionPrompt,
      }));
  } catch {
    return [];
  }
}

// The actual extraction call — uses the SDK query with haiku
// This is called asynchronously after session completion
export async function extractLearnings(
  agentId: string,
  agentName: string,
  sessionPrompt: string,
  messages: Array<{ role: string; content: string }>,
  existingMemory: string,
  queryFn: (prompt: string) => Promise<string>,
): Promise<LearningProposal[]> {
  try {
    const prompt = buildExtractionPrompt(agentId, sessionPrompt, messages, existingMemory);
    const response = await queryFn(prompt);
    return parseExtractionResponse(response, agentId, agentName, sessionPrompt);
  } catch {
    // Silent failure — extraction is best-effort
    return [];
  }
}
```

- [ ] **Step 4: Export from engine index**

Add to `server/src/engine/index.ts`:
```typescript
export * from "./learning-extractor.js";
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test -w server -- --run server/tests/engine/learning-extractor.test.ts`
Expected: All 5 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add server/src/engine/learning-extractor.ts server/tests/engine/learning-extractor.test.ts server/src/engine/index.ts
git commit -m "feat: implement learning-extractor for supervised memory proposals"
```

---

### Task 6: Pending Learnings Queue (Server-side)

**Files:**
- Modify: `server/src/engine/memory-manager.ts` (add pending queue)

- [ ] **Step 1: Write failing tests for pending queue**

Add to `server/tests/engine/memory-manager.test.ts`:

```typescript
import {
  // ... existing imports
  addPendingLearning,
  getPendingLearnings,
  approveLearning,
  discardLearning,
} from "../../src/engine/memory-manager.js";
import type { LearningProposal } from "@oficina/shared";

describe("pending learnings queue", () => {
  let projectPath: string;

  beforeEach(async () => {
    projectPath = await mkdtemp(join(tmpdir(), "oficina-test-"));
    await initMemory(projectPath);
  });

  afterEach(async () => {
    await rm(projectPath, { recursive: true, force: true });
  });

  it("addPendingLearning and getPendingLearnings round-trip", () => {
    const proposal: LearningProposal = {
      id: "abc123",
      agentId: "flow-analyzer",
      agentName: "Flow Analyzer",
      category: "project",
      targetFile: "project.md",
      content: "Uses Express 5",
      createdAt: new Date().toISOString(),
      sessionPrompt: "Analyze project",
    };
    addPendingLearning(proposal);
    const pending = getPendingLearnings();
    expect(pending).toHaveLength(1);
    expect(pending[0].id).toBe("abc123");
  });

  it("approveLearning writes to memory and removes from queue", async () => {
    const proposal: LearningProposal = {
      id: "def456",
      agentId: "test-runner",
      agentName: "Test Runner",
      category: "project",
      targetFile: "project.md",
      content: "Tests use Vitest 3",
      createdAt: new Date().toISOString(),
      sessionPrompt: "Run tests",
    };
    addPendingLearning(proposal);
    await approveLearning(projectPath, "def456");
    expect(getPendingLearnings()).toHaveLength(0);
    const file = await readMemoryFile(projectPath, "project.md");
    expect(file!.content).toContain("Tests use Vitest 3");
  });

  it("discardLearning removes from queue without writing", async () => {
    const proposal: LearningProposal = {
      id: "ghi789",
      agentId: "test-runner",
      agentName: "Test Runner",
      category: "project",
      targetFile: "project.md",
      content: "Irrelevant info",
      createdAt: new Date().toISOString(),
      sessionPrompt: "Something",
    };
    addPendingLearning(proposal);
    discardLearning("ghi789");
    expect(getPendingLearnings()).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run server/tests/engine/memory-manager.test.ts`
Expected: FAIL — addPendingLearning is not exported

- [ ] **Step 3: Add pending queue to memory-manager**

Add to the end of `server/src/engine/memory-manager.ts`:

```typescript
// ─── Pending Learnings Queue (in-memory, project-scoped) ─

const pendingQueues = new Map<string, LearningProposal[]>();

function getQueue(projectPath: string): LearningProposal[] {
  if (!pendingQueues.has(projectPath)) {
    pendingQueues.set(projectPath, []);
  }
  return pendingQueues.get(projectPath)!;
}

export function addPendingLearning(projectPath: string, proposal: LearningProposal): void {
  getQueue(projectPath).push(proposal);
}

export function getPendingLearnings(projectPath: string): LearningProposal[] {
  return [...getQueue(projectPath)];
}

export async function approveLearning(projectPath: string, proposalId: string): Promise<boolean> {
  const queue = getQueue(projectPath);
  const index = queue.findIndex((p) => p.id === proposalId);
  if (index === -1) return false;

  const proposal = queue[index];

  if (proposal.category === "agent") {
    // Append to agent memory file
    await appendToMemoryFile(
      projectPath,
      proposal.targetFile,
      `- ${proposal.content} _(learned ${proposal.createdAt.split("T")[0]})_`,
    );
  } else {
    await appendToMemoryFile(
      projectPath,
      proposal.targetFile,
      `- ${proposal.content} _(learned ${proposal.createdAt.split("T")[0]})_`,
    );
  }

  queue.splice(index, 1);
  return true;
}

export async function approveAllLearnings(projectPath: string): Promise<number> {
  const queue = getQueue(projectPath);
  let approved = 0;
  while (queue.length > 0) {
    const ok = await approveLearning(projectPath, queue[0].id);
    if (ok) approved++;
  }
  return approved;
}

export function discardLearning(projectPath: string, proposalId: string): boolean {
  const queue = getQueue(projectPath);
  const index = queue.findIndex((p) => p.id === proposalId);
  if (index === -1) return false;
  queue.splice(index, 1);
  return true;
}

export function updatePendingLearning(projectPath: string, proposalId: string, content: string): boolean {
  const queue = getQueue(projectPath);
  const proposal = queue.find((p) => p.id === proposalId);
  if (!proposal) return false;
  proposal.content = content;
  return true;
}
```

Add the import for `LearningProposal` at the top of the file:
```typescript
import type { MemoryFile, MemoryCategory, LearningProposal } from "@oficina/shared";
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run server/tests/engine/memory-manager.test.ts`
Expected: All 10 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/engine/memory-manager.ts server/tests/engine/memory-manager.test.ts
git commit -m "feat: add pending learnings queue with approve/discard/edit"
```

---

### Task 7: Memory API Routes

**Files:**
- Modify: `server/src/routes.ts` (add memory routes)

- [ ] **Step 1: Add memory route imports**

At the top of `server/src/routes.ts`, add:
```typescript
import {
  initMemory,
  readMemoryFile,
  writeMemoryFile,
  listMemoryFiles,
  getPendingLearnings,
  approveLearning,
  discardLearning,
  updatePendingLearning,
} from "./engine/index.js";
```

- [ ] **Step 2: Add GET /api/memory route**

After the existing routes (before the export), add:
```typescript
// ─── Memory Routes ───────────────────────────────────────

app.get("/api/memory", async (_req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });

  await initMemory(state.path);
  const files = await listMemoryFiles(state.path);
  return res.json({ files });
});

// IMPORTANT: /api/memory/pending MUST be defined BEFORE /api/memory/:filename
// to prevent Express from matching "pending" as a :filename param.

app.get("/api/memory/pending", async (_req, res) => {
  const pending = getPendingLearnings();
  return res.json({ pending });
});

app.get("/api/memory/:filename", async (req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });

  const filename = req.params.filename.replace("--", "/"); // agents--flow-analyzer.md → agents/flow-analyzer.md
  const file = await readMemoryFile(state.path, filename);
  if (!file) return res.status(404).json({ error: "Memory file not found" });
  return res.json(file);
});

app.put("/api/memory/:filename", async (req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });

  const { content } = req.body;
  if (typeof content !== "string") return res.status(400).json({ error: "content required" });

  const filename = req.params.filename.replace("--", "/");
  await writeMemoryFile(state.path, filename, content);
  broadcast({ type: "memory:updated", filename } as any);
  return res.json({ ok: true });
});

// NOTE: GET /api/memory/pending is defined above, before /api/memory/:filename

app.post("/api/memory/pending/:id", async (req, res) => {
  const state = getState();
  if (!state) return res.status(400).json({ error: "No project connected" });

  const { action, content } = req.body; // action: "approve" | "discard" | "edit"
  const proposalId = req.params.id;

  if (action === "approve") {
    const ok = await approveLearning(state.path, proposalId);
    if (!ok) return res.status(404).json({ error: "Proposal not found" });
    broadcast({ type: "memory:updated", filename: "approved" } as any);
  } else if (action === "discard") {
    const ok = discardLearning(proposalId);
    if (!ok) return res.status(404).json({ error: "Proposal not found" });
  } else if (action === "edit") {
    if (typeof content !== "string") return res.status(400).json({ error: "content required" });
    const ok = updatePendingLearning(proposalId, content);
    if (!ok) return res.status(404).json({ error: "Proposal not found" });
  } else {
    return res.status(400).json({ error: "Invalid action. Use: approve, discard, edit" });
  }

  return res.json({ ok: true, remaining: getPendingLearnings().length });
});
```

- [ ] **Step 3: Verify build passes**

Run: `npm run build -w server`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add server/src/routes.ts
git commit -m "feat: add memory API routes (list, read, write, pending learnings)"
```

---

### Task 8: WebSocket Memory Events + Shared Types

**Files:**
- Modify: `shared/src/types.ts` (add memory WSEvent variants)

- [ ] **Step 1: Add memory events to WSEvent union**

In `shared/src/types.ts`, add to the `WSEvent` type union:
```typescript
  | { type: "memory:learning-ready"; count: number; agentName: string }
  | { type: "memory:updated"; filename: string }
```

- [ ] **Step 2: Build shared**

Run: `npm run build -w shared`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add shared/src/types.ts
git commit -m "feat: add memory WebSocket event types"
```

---

### Task 9: Trigger Learning Extraction Post-Session

**Files:**
- Modify: `server/src/agent-process.ts` (add post-session extraction hook)

- [ ] **Step 1: Add extraction imports**

Add to imports in `agent-process.ts`:
```typescript
import { extractLearnings } from "./engine/learning-extractor.js";
import { addPendingLearning, listMemoryFiles } from "./engine/index.js";
import { buildMemoryBlock } from "./engine/memory-injector.js";
```

- [ ] **Step 2: Add extraction trigger after session completion**

Find where the agent session transitions to "done" status (look for `session.status = "done"` or the result handling). After the session is marked as done, add:

```typescript
// Async learning extraction — fire and forget
(async () => {
  try {
    const state = getState();
    if (!state) return;

    const globalFiles = await listMemoryFiles(state.path);
    const globalOnly = globalFiles.filter((f) => f.category !== "agent");
    const agentMem = globalFiles.find(
      (f) => f.category === "agent" && f.filename.includes(session.agentType),
    );
    const existingMemory = buildMemoryBlock(globalOnly, agentMem || null);

    // Collect messages from this session (simplified — use assistant/user messages)
    const proc = getAgentSession(session.id);
    const messages = (proc as any)._messages || [];

    const proposals = await extractLearnings(
      session.agentType,
      session.agentType, // agentName
      session.prompt,
      messages,
      existingMemory,
      async (prompt) => {
        // Use a lightweight query for extraction
        // This would ideally use haiku, but for now reuse the existing query infrastructure
        // TODO: implement lightweight extraction query with haiku model
        return prompt; // placeholder — will be implemented with actual API call
      },
    );

    if (proposals.length > 0) {
      for (const p of proposals) addPendingLearning(p);
      broadcast({
        type: "memory:learning-ready",
        count: proposals.length,
        agentName: session.agentType,
      } as any);
    }
  } catch {
    // Silent failure — extraction is best-effort
  }
})();
```

- [ ] **Step 3: Verify build passes**

Run: `npm run build -w server`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add server/src/agent-process.ts
git commit -m "feat: trigger learning extraction after agent session completion"
```

---

### Task 10: MCP Tools — Memory Access for Agents

**Files:**
- Modify: `server/src/mcp-tools.ts`

- [ ] **Step 1: Add getProjectMemory tool**

Add after the existing tools in `createOfficeMcpServer()`:

```typescript
{
  name: "getProjectMemory",
  description: "Read the project's memory files (project context, decisions, preferences)",
  inputSchema: { type: "object" as const, properties: {} },
  async execute() {
    const state = getState();
    if (!state) return { content: [{ type: "text" as const, text: "No project connected" }] };

    const files = await listMemoryFiles(state.path);
    const summary = files
      .map((f) => `### ${f.filename}\n${f.content}`)
      .join("\n\n---\n\n");

    return { content: [{ type: "text" as const, text: summary || "No memory files found" }] };
  },
},
{
  name: "proposeMemory",
  description: "Propose a new memory entry for user review. Will NOT be saved automatically.",
  inputSchema: {
    type: "object" as const,
    properties: {
      category: {
        type: "string",
        enum: ["project", "decisions", "preferences", "agent"],
        description: "Category: project (tech facts), decisions (architecture), preferences (coding style), agent (your domain knowledge)",
      },
      content: {
        type: "string",
        description: "The knowledge to remember",
      },
    },
    required: ["category", "content"],
  },
  async execute(args: { category: string; content: string }) {
    const proposal: LearningProposal = {
      id: randomBytes(6).toString("hex"),
      agentId: "mcp-tool",
      agentName: "Agent (via MCP)",
      category: args.category as MemoryCategory,
      targetFile:
        args.category === "agent"
          ? "agents/mcp-tool.md"
          : { project: "project.md", decisions: "decisions.md", preferences: "preferences.md" }[args.category] || "project.md",
      content: args.content,
      createdAt: new Date().toISOString(),
      sessionPrompt: "Proposed via MCP tool",
    };
    addPendingLearning(proposal);
    broadcast({
      type: "memory:learning-ready",
      count: getPendingLearnings().length,
      agentName: proposal.agentName,
    } as any);

    return {
      content: [{ type: "text" as const, text: `Memory proposal queued for user review: "${args.content}"` }],
    };
  },
},
```

- [ ] **Step 2: Add required imports to mcp-tools.ts**

```typescript
import { listMemoryFiles, addPendingLearning, getPendingLearnings } from "./engine/index.js";
import type { LearningProposal, MemoryCategory } from "@oficina/shared";
import { randomBytes } from "crypto";
```

- [ ] **Step 3: Verify build passes**

Run: `npm run build -w server`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add server/src/mcp-tools.ts
git commit -m "feat: add getProjectMemory and proposeMemory MCP tools"
```

---

### Task 11: Client Store — Memory Slice

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add memory types and state to store**

Add imports at the top of `store.ts`:
```typescript
import type { MemoryFile, LearningProposal } from "@oficina/shared";
```

Add to the `OfficeStore` interface:
```typescript
  // Memory
  memoryFiles: MemoryFile[];
  pendingLearnings: LearningProposal[];
  setMemoryFiles: (files: MemoryFile[]) => void;
  setPendingLearnings: (pending: LearningProposal[]) => void;
  addPendingLearnings: (proposals: LearningProposal[], agentName: string) => void;
  removePendingLearning: (id: string) => void;
```

Add to the store creation (inside `create()`):
```typescript
  memoryFiles: [],
  pendingLearnings: [],
  setMemoryFiles: (files) => set({ memoryFiles: files }),
  setPendingLearnings: (pending) => set({ pendingLearnings: pending }),
  addPendingLearnings: (proposals, agentName) =>
    set((s) => ({
      pendingLearnings: [...s.pendingLearnings, ...proposals],
    })),
  removePendingLearning: (id) =>
    set((s) => ({
      pendingLearnings: s.pendingLearnings.filter((p) => p.id !== id),
    })),
```

- [ ] **Step 2: Verify build passes**

Run: `npm run build -w client`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add client/src/store.ts
git commit -m "feat: add memory slice to Zustand store"
```

---

### Task 12: WebSocket Client — Memory Event Handlers

**Files:**
- Modify: `client/src/ws-client.ts`

- [ ] **Step 1: Add memory event handlers**

In the WebSocket message handler switch statement, add cases:

```typescript
case "memory:learning-ready": {
  const memData = data as { type: "memory:learning-ready"; count: number; agentName: string };
  store.addActivity({
    type: "activity",
    event: `${memData.agentName} aprendió ${memData.count} cosa(s) nueva(s)`,
    agentId: memData.agentName,
    agentName: memData.agentName,
    timestamp: new Date().toISOString(),
  });
  // Fetch updated pending learnings
  fetch(`http://localhost:${SERVER_PORT}/api/memory/pending`)
    .then((r) => r.json())
    .then((data) => store.setPendingLearnings(data.pending))
    .catch(() => {});
  break;
}

case "memory:updated": {
  // Refresh memory files
  fetch(`http://localhost:${SERVER_PORT}/api/memory`)
    .then((r) => r.json())
    .then((data) => store.setMemoryFiles(data.files))
    .catch(() => {});
  break;
}
```

- [ ] **Step 2: Verify build passes**

Run: `npm run build -w client`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add client/src/ws-client.ts
git commit -m "feat: add memory WebSocket event handlers"
```

---

### Task 13: MemoryPanel Component

**Files:**
- Create: `client/src/components/MemoryPanel.tsx`

- [ ] **Step 1: Create MemoryPanel component**

```tsx
// client/src/components/MemoryPanel.tsx
import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import { SERVER_PORT } from "@oficina/shared";
import { LearningReview } from "./LearningReview";
import type { MemoryFile } from "@oficina/shared";

export function MemoryPanel() {
  const memoryFiles = useOfficeStore((s) => s.memoryFiles);
  const pendingLearnings = useOfficeStore((s) => s.pendingLearnings);
  const setMemoryFiles = useOfficeStore((s) => s.setMemoryFiles);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<"files" | "pending">("files");

  useEffect(() => {
    fetch(`http://localhost:${SERVER_PORT}/api/memory`)
      .then((r) => r.json())
      .then((data) => setMemoryFiles(data.files))
      .catch(() => {});
    fetch(`http://localhost:${SERVER_PORT}/api/memory/pending`)
      .then((r) => r.json())
      .then((data) => useOfficeStore.getState().setPendingLearnings(data.pending))
      .catch(() => {});
  }, []);

  const selected = memoryFiles.find((f) => f.filename === selectedFile);

  async function saveEdit() {
    if (!selectedFile) return;
    const encoded = selectedFile.replace("/", "--");
    await fetch(`http://localhost:${SERVER_PORT}/api/memory/${encoded}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: editContent }),
    });
    setEditing(false);
    // Refresh
    const res = await fetch(`http://localhost:${SERVER_PORT}/api/memory`);
    const data = await res.json();
    setMemoryFiles(data.files);
  }

  const CATEGORY_LABELS: Record<string, string> = {
    project: "Proyecto",
    decisions: "Decisiones",
    preferences: "Preferencias",
    agent: "Agente",
  };

  const CATEGORY_ICONS: Record<string, string> = {
    project: "\u25C6",
    decisions: "\u25B6",
    preferences: "\u2605",
    agent: "\u25CB",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", gap: 0 }}>
      {/* Tab bar */}
      <div style={{ display: "flex", borderBottom: "1px solid #3a3a4a", padding: "4px 8px", gap: 8 }}>
        <button
          onClick={() => setTab("files")}
          style={{
            background: tab === "files" ? "#2a2a3a" : "transparent",
            color: tab === "files" ? "#e0d0c0" : "#8b7355",
            border: "1px solid #3a3a4a",
            borderRadius: 4,
            padding: "4px 12px",
            cursor: "pointer",
            fontSize: 12,
          }}
        >
          Archivos
        </button>
        <button
          onClick={() => setTab("pending")}
          style={{
            background: tab === "pending" ? "#2a2a3a" : "transparent",
            color: tab === "pending" ? "#e0d0c0" : "#8b7355",
            border: "1px solid #3a3a4a",
            borderRadius: 4,
            padding: "4px 12px",
            cursor: "pointer",
            fontSize: 12,
            position: "relative",
          }}
        >
          Aprendizajes
          {pendingLearnings.length > 0 && (
            <span
              style={{
                position: "absolute",
                top: -4,
                right: -4,
                background: "#c67b5c",
                color: "#fff",
                borderRadius: "50%",
                width: 16,
                height: 16,
                fontSize: 10,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {pendingLearnings.length}
            </span>
          )}
        </button>
      </div>

      {tab === "files" && (
        <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
          {/* File list */}
          <div
            style={{
              width: 200,
              borderRight: "1px solid #3a3a4a",
              overflowY: "auto",
              padding: 8,
            }}
          >
            {memoryFiles.map((f) => (
              <div
                key={f.filename}
                onClick={() => {
                  setSelectedFile(f.filename);
                  setEditContent(f.content);
                  setEditing(false);
                }}
                style={{
                  padding: "6px 8px",
                  cursor: "pointer",
                  background: selectedFile === f.filename ? "#2a2a3a" : "transparent",
                  borderRadius: 4,
                  marginBottom: 2,
                  fontSize: 12,
                  color: selectedFile === f.filename ? "#e0d0c0" : "#8b7355",
                }}
              >
                <span style={{ marginRight: 6 }}>{CATEGORY_ICONS[f.category] || "\u25CB"}</span>
                {f.filename}
              </div>
            ))}
            {memoryFiles.length === 0 && (
              <div style={{ color: "#555", fontSize: 12, padding: 8 }}>
                Sin archivos de memoria
              </div>
            )}
          </div>

          {/* File content */}
          <div style={{ flex: 1, padding: 12, overflowY: "auto" }}>
            {selected ? (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                  <span style={{ color: "#c67b5c", fontSize: 13, fontWeight: 600 }}>
                    {CATEGORY_LABELS[selected.category] || selected.category} — {selected.filename}
                  </span>
                  <button
                    onClick={() => {
                      if (editing) {
                        saveEdit();
                      } else {
                        setEditing(true);
                        setEditContent(selected.content);
                      }
                    }}
                    style={{
                      background: editing ? "#2e6b4a" : "#3a3a4a",
                      color: "#e0d0c0",
                      border: "none",
                      borderRadius: 4,
                      padding: "2px 10px",
                      cursor: "pointer",
                      fontSize: 11,
                    }}
                  >
                    {editing ? "Guardar" : "Editar"}
                  </button>
                </div>
                {editing ? (
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    style={{
                      width: "100%",
                      height: "calc(100% - 40px)",
                      background: "#1a1a2a",
                      color: "#e0d0c0",
                      border: "1px solid #3a3a4a",
                      borderRadius: 4,
                      padding: 8,
                      fontSize: 12,
                      fontFamily: "monospace",
                      resize: "none",
                    }}
                  />
                ) : (
                  <pre
                    style={{
                      color: "#c0b090",
                      fontSize: 12,
                      fontFamily: "monospace",
                      whiteSpace: "pre-wrap",
                      lineHeight: 1.5,
                    }}
                  >
                    {selected.content}
                  </pre>
                )}
              </>
            ) : (
              <div style={{ color: "#555", fontSize: 12, textAlign: "center", marginTop: 40 }}>
                Selecciona un archivo de memoria
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "pending" && <LearningReview />}
    </div>
  );
}
```

- [ ] **Step 2: Verify it compiles (no runtime test yet)**

Run: `npm run build -w client`
Expected: Build succeeds (LearningReview will be created next).

Note: This step may fail until LearningReview is created. If so, temporarily comment out the LearningReview import and usage, verify build, then uncomment after Task 14.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/MemoryPanel.tsx
git commit -m "feat: add MemoryPanel component for viewing/editing project memory"
```

---

### Task 14: LearningReview Component

**Files:**
- Create: `client/src/components/LearningReview.tsx`

- [ ] **Step 1: Create LearningReview component**

```tsx
// client/src/components/LearningReview.tsx
import { useState } from "react";
import { useOfficeStore } from "../store";
import { SERVER_PORT } from "@oficina/shared";
import type { LearningProposal } from "@oficina/shared";

const CATEGORY_LABELS: Record<string, string> = {
  project: "Proyecto",
  decisions: "Decisiones",
  preferences: "Preferencias",
  agent: "Agente",
};

export function LearningReview() {
  const pendingLearnings = useOfficeStore((s) => s.pendingLearnings);
  const removePendingLearning = useOfficeStore((s) => s.removePendingLearning);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  async function handleAction(proposal: LearningProposal, action: "approve" | "discard") {
    await fetch(`http://localhost:${SERVER_PORT}/api/memory/pending/${proposal.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    removePendingLearning(proposal.id);
  }

  async function handleEdit(proposal: LearningProposal) {
    await fetch(`http://localhost:${SERVER_PORT}/api/memory/pending/${proposal.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "edit", content: editText }),
    });
    setEditingId(null);
  }

  async function approveAll() {
    for (const p of pendingLearnings) {
      await handleAction(p, "approve");
    }
  }

  if (pendingLearnings.length === 0) {
    return (
      <div style={{ padding: 20, textAlign: "center", color: "#555", fontSize: 12 }}>
        No hay aprendizajes pendientes por revisar
      </div>
    );
  }

  return (
    <div style={{ padding: 12, overflowY: "auto", flex: 1 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
        <span style={{ color: "#c67b5c", fontSize: 13, fontWeight: 600 }}>
          {pendingLearnings.length} aprendizaje(s) pendiente(s)
        </span>
        <button
          onClick={approveAll}
          style={{
            background: "#2e6b4a",
            color: "#e0d0c0",
            border: "none",
            borderRadius: 4,
            padding: "4px 12px",
            cursor: "pointer",
            fontSize: 11,
          }}
        >
          Aprobar todos
        </button>
      </div>

      {pendingLearnings.map((p) => (
        <div
          key={p.id}
          style={{
            background: "#1e1e2e",
            border: "1px solid #3a3a4a",
            borderRadius: 6,
            padding: 12,
            marginBottom: 8,
          }}
        >
          {/* Header */}
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 11, color: "#8b7355" }}>
              {p.agentName} — {CATEGORY_LABELS[p.category] || p.category}
            </span>
            <span style={{ fontSize: 10, color: "#555" }}>
              → {p.targetFile}
            </span>
          </div>

          {/* Content */}
          {editingId === p.id ? (
            <div>
              <textarea
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                style={{
                  width: "100%",
                  height: 60,
                  background: "#1a1a2a",
                  color: "#e0d0c0",
                  border: "1px solid #3a3a4a",
                  borderRadius: 4,
                  padding: 6,
                  fontSize: 12,
                  fontFamily: "monospace",
                  resize: "vertical",
                  marginBottom: 6,
                }}
              />
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  onClick={() => handleEdit(p)}
                  style={{ background: "#2e6b4a", color: "#e0d0c0", border: "none", borderRadius: 4, padding: "2px 8px", cursor: "pointer", fontSize: 11 }}
                >
                  Guardar
                </button>
                <button
                  onClick={() => setEditingId(null)}
                  style={{ background: "#3a3a4a", color: "#8b7355", border: "none", borderRadius: 4, padding: "2px 8px", cursor: "pointer", fontSize: 11 }}
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <p style={{ color: "#c0b090", fontSize: 12, margin: "4px 0 8px", lineHeight: 1.4 }}>
              {p.content}
            </p>
          )}

          {/* Context */}
          <div style={{ fontSize: 10, color: "#555", marginBottom: 8 }}>
            Sesión: {p.sessionPrompt.slice(0, 80)}{p.sessionPrompt.length > 80 ? "..." : ""}
          </div>

          {/* Actions */}
          {editingId !== p.id && (
            <div style={{ display: "flex", gap: 6 }}>
              <button
                onClick={() => handleAction(p, "approve")}
                style={{
                  background: "#2e6b4a",
                  color: "#e0d0c0",
                  border: "none",
                  borderRadius: 4,
                  padding: "3px 10px",
                  cursor: "pointer",
                  fontSize: 11,
                }}
              >
                Aprobar
              </button>
              <button
                onClick={() => {
                  setEditingId(p.id);
                  setEditText(p.content);
                }}
                style={{
                  background: "#3a3a4a",
                  color: "#e0d0c0",
                  border: "none",
                  borderRadius: 4,
                  padding: "3px 10px",
                  cursor: "pointer",
                  fontSize: 11,
                }}
              >
                Editar
              </button>
              <button
                onClick={() => handleAction(p, "discard")}
                style={{
                  background: "#3a2020",
                  color: "#c08080",
                  border: "none",
                  borderRadius: 4,
                  padding: "3px 10px",
                  cursor: "pointer",
                  fontSize: 11,
                }}
              >
                Descartar
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 2: Verify build passes**

Run: `npm run build -w client`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add client/src/components/LearningReview.tsx
git commit -m "feat: add LearningReview component for approving/editing/discarding proposals"
```

---

### Task 15: Wire MemoryPanel into MainPanel

**Files:**
- Modify: `client/src/components/MainPanel.tsx`

- [ ] **Step 1: Add import**

Add to imports in `MainPanel.tsx`:
```typescript
import { MemoryPanel } from "./MemoryPanel";
```

- [ ] **Step 2: Add "memoria" to Tab type and tab rendering**

Update the `Tab` type (line 15) — it already accepts `string`, so no change needed.

In the tab bar section of MainPanel, add a "Memoria" tab button (find the existing tab buttons and add after them):
```tsx
<button
  onClick={() => setActiveTab("memoria")}
  style={{
    // same style pattern as existing tabs
    background: activeTab === "memoria" ? "#2a2a3a" : "transparent",
    color: activeTab === "memoria" ? "#e0d0c0" : "#8b7355",
    border: "1px solid #3a3a4a",
    borderRadius: 4,
    padding: "4px 12px",
    cursor: "pointer",
    fontSize: 12,
  }}
>
  Memoria
  {pendingCount > 0 && (
    <span style={{
      marginLeft: 4,
      background: "#c67b5c",
      color: "#fff",
      borderRadius: "50%",
      padding: "0 5px",
      fontSize: 10,
    }}>
      {pendingCount}
    </span>
  )}
</button>
```

Add pending count state:
```typescript
const pendingLearnings = useOfficeStore((s) => s.pendingLearnings);
const pendingCount = pendingLearnings.length;
```

- [ ] **Step 3: Add MemoryPanel to content rendering**

In the content area switch/conditional rendering, add:
```tsx
{activeTab === "memoria" && <MemoryPanel />}
```

- [ ] **Step 4: Verify build passes**

Run: `npm run build -w client`
Expected: Build succeeds.

- [ ] **Step 5: Commit**

```bash
git add client/src/components/MainPanel.tsx
git commit -m "feat: wire MemoryPanel into MainPanel with Memoria tab and badge"
```

---

### Task 16: Initialize Memory on Project Connect

**Files:**
- Modify: `server/src/routes.ts` (in the POST /api/connect handler)

- [ ] **Step 1: Add initMemory call to connect route**

In the `POST /api/connect` route handler, after the existing `initOfficeForProject()` call, add:

```typescript
import { initMemory } from "./engine/index.js";

// Inside POST /api/connect, after initOfficeForProject:
await initMemory(projectPath);
```

- [ ] **Step 2: Verify build passes**

Run: `npm run build -w server`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add server/src/routes.ts
git commit -m "feat: initialize memory directory structure on project connect"
```

---

### Task 17: End-to-End Verification

- [ ] **Step 1: Run all server tests**

Run: `npm test -w server -- --run`
Expected: All tests pass including new memory tests.

- [ ] **Step 2: Build all packages**

Run: `npm run build`
Expected: shared, server, and client all build successfully.

- [ ] **Step 3: Manual verification checklist**

Start the dev server (`npm run dev`) and verify:
1. Connect to a project → `.claude/oficina/memory/` directory is created with project.md, decisions.md, preferences.md
2. Click "Memoria" tab → MemoryPanel loads with the 3 files listed
3. Click a file → content is displayed
4. Click "Editar" → can edit and save
5. "Aprendizajes" tab shows "No hay aprendizajes pendientes"

- [ ] **Step 4: Final commit if any fixes needed**

```bash
git add -A
git commit -m "fix: resolve any issues found during e2e verification"
```
