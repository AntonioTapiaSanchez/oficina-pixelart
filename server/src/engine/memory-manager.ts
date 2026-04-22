import { readFile, writeFile, mkdir, readdir, access, stat } from "fs/promises";
import { join } from "path";
import type { MemoryFile, MemoryCategory, LearningProposal } from "@oficina/shared";

const MEMORY_DIR = ".claude/oficina/memory";
const AGENTS_DIR = "agents";

// ─── Cache (TTL-based, invalidated on writes) ───────────
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface MemCacheEntry<T> {
  data: T;
  timestamp: number;
}

const memoryListCache = new Map<string, MemCacheEntry<MemoryFile[]>>();
const agentMemoryCache = new Map<string, MemCacheEntry<MemoryFile | null>>();

function getMemCached<T>(cache: Map<string, MemCacheEntry<T>>, key: string): T | undefined {
  const entry = cache.get(key);
  if (entry && Date.now() - entry.timestamp < CACHE_TTL_MS) return entry.data;
  if (entry) cache.delete(key);
  return undefined;
}

function setMemCache<T>(cache: Map<string, MemCacheEntry<T>>, key: string, data: T): void {
  cache.set(key, { data, timestamp: Date.now() });
}

/** Invalidate memory caches (call after memory writes) */
export function invalidateMemoryCache(projectPath?: string, agentId?: string): void {
  if (projectPath) {
    memoryListCache.delete(projectPath);
    if (agentId) {
      agentMemoryCache.delete(`${projectPath}::${agentId}`);
    } else {
      for (const key of agentMemoryCache.keys()) {
        if (key.startsWith(projectPath)) agentMemoryCache.delete(key);
      }
    }
  } else {
    memoryListCache.clear();
    agentMemoryCache.clear();
  }
}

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
    const fileStat = await stat(filePath);
    const category = categoryFromFilename(filename);
    return {
      category,
      filename,
      content,
      updatedAt: fileStat.mtime.toISOString(),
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
  invalidateMemoryCache(projectPath);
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
    // file doesn't exist yet
  }
  const separator = existing.endsWith("\n") || existing === "" ? "" : "\n";
  await writeFile(filePath, existing + separator + content + "\n", "utf-8");
  invalidateMemoryCache(projectPath);
}

export async function readAgentMemory(
  projectPath: string,
  agentId: string,
): Promise<MemoryFile | null> {
  const cacheKey = `${projectPath}::${agentId}`;
  const cached = getMemCached(agentMemoryCache, cacheKey);
  if (cached !== undefined) return cached;

  const result = await readMemoryFile(projectPath, `${AGENTS_DIR}/${agentId}.md`);
  setMemCache(agentMemoryCache, cacheKey, result);
  return result;
}

export async function writeAgentMemory(
  projectPath: string,
  agentId: string,
  content: string,
): Promise<void> {
  await ensureDir(agentsPath(projectPath));
  const filename = `${AGENTS_DIR}/${agentId}.md`;
  await writeMemoryFile(projectPath, filename, `# Agent Memory: ${agentId}\n\n${content}\n`);
  invalidateMemoryCache(projectPath, agentId);
}

export async function listMemoryFiles(projectPath: string): Promise<MemoryFile[]> {
  const cached = getMemCached(memoryListCache, projectPath);
  if (cached !== undefined) return cached;

  const files: MemoryFile[] = [];
  const dir = memoryPath(projectPath);

  try {
    const globalEntries = await readdir(dir);
    for (const entry of globalEntries) {
      if (entry.endsWith(".md")) {
        const file = await readMemoryFile(projectPath, entry);
        if (file) files.push(file);
      }
    }

    try {
      const agentEntries = await readdir(agentsPath(projectPath));
      for (const entry of agentEntries) {
        if (entry.endsWith(".md")) {
          const file = await readMemoryFile(projectPath, `${AGENTS_DIR}/${entry}`);
          if (file) files.push(file);
        }
      }
    } catch {
      // agents dir may not exist
    }
  } catch {
    // memory dir may not exist
  }

  setMemCache(memoryListCache, projectPath, files);
  return files;
}

function categoryFromFilename(filename: string): MemoryCategory {
  if (filename.startsWith(AGENTS_DIR + "/")) return "agent";
  const match = GLOBAL_FILES.find((f) => f.filename === filename);
  return match ? match.category : "project";
}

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
  await appendToMemoryFile(
    projectPath,
    proposal.targetFile,
    `- ${proposal.content} _(learned ${proposal.createdAt.split("T")[0]})_`,
  );

  queue.splice(index, 1);
  return true;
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
