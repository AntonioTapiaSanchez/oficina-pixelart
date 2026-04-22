import matter from "gray-matter";
import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { join } from "node:path";

const WORKSPACE_BASE = ".claude/oficina/workspaces";
const SESSIONS_DIR = "sessions";
const INDEX_FILE = "_digest-index.json";

function sessionsPath(projectPath: string, agentType: string): string {
  return join(projectPath, WORKSPACE_BASE, agentType, SESSIONS_DIR);
}

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function extractSummary(raw: string): string {
  const match = raw.match(/## Resumen\n(.+)/);
  return match ? match[1].trim() : "";
}

export interface SessionDigest {
  sessionId: string;
  agentType: string;
  prompt: string;
  status: "success" | "error";
  summary: string;
  whatWasDone: string;
  decisions: string[];
  discoveries: string[];
  filesModified: string[];
  filesRead: string[];
  concepts: string[];
  problems: string[];
  duration: number;
  timestamp: string;
}

export interface DigestIndexEntry {
  fileName: string;
  sessionId: string;
  agentType: string;
  summary: string;
  concepts: string[];
  filesModified: string[];
  timestamp: string;
  status: "success" | "error";
}

export function buildDigestPrompt(
  agentType: string,
  sessionPrompt: string,
  messages: Array<{ role: string; content: string }>,
): string {
  const recentMessages = messages.slice(-30);
  const conversationSummary = recentMessages
    .map((m) => `[${m.role}]: ${m.content.slice(0, 400)}`)
    .join("\n");

  return `You are a session digest assistant. Summarize what happened in this agent session for "${agentType}".

## Session Prompt
${sessionPrompt}

## Conversation (last messages)
${conversationSummary}

## Instructions
Generate a concise digest of this session. Return a JSON object with:
- "summary": One-line summary, max 120 chars, suitable for inline notifications
- "whatWasDone": Detailed description of what was accomplished
- "decisions": Array of key decisions made during the session
- "discoveries": Array of interesting findings or discoveries
- "filesModified": Array of file paths that were modified
- "filesRead": Array of file paths that were read
- "concepts": Array of key concepts or topics involved
- "problems": Array of problems encountered (empty if none)

IMPORTANT: Return ONLY the JSON object, no other text.`;
}

export function parseDigestResponse(
  response: string,
  sessionId: string,
  agentType: string,
  prompt: string,
  duration: number,
): SessionDigest | null {
  try {
    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]);

    if (!parsed.summary || !parsed.whatWasDone) return null;

    return {
      sessionId,
      agentType,
      prompt: prompt.slice(0, 500),
      status: "success",
      summary: parsed.summary.slice(0, 150),
      whatWasDone: parsed.whatWasDone,
      decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
      discoveries: Array.isArray(parsed.discoveries) ? parsed.discoveries : [],
      filesModified: Array.isArray(parsed.filesModified) ? parsed.filesModified : [],
      filesRead: Array.isArray(parsed.filesRead) ? parsed.filesRead : [],
      concepts: Array.isArray(parsed.concepts) ? parsed.concepts : [],
      problems: Array.isArray(parsed.problems) ? parsed.problems : [],
      duration,
      timestamp: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function saveDigest(projectPath: string, digest: SessionDigest): Promise<string> {
  const dir = sessionsPath(projectPath, digest.agentType);
  await mkdir(dir, { recursive: true });

  const datePrefix = digest.timestamp.slice(0, 10);
  const sessionSlug = slugify(digest.summary.slice(0, 40));
  const fileName = `${datePrefix}-${digest.agentType}-${sessionSlug}.md`;
  const filePath = join(dir, fileName);

  const frontmatter = {
    type: "session-digest",
    sessionId: digest.sessionId,
    agentType: digest.agentType,
    status: digest.status,
    date: digest.timestamp,
    duration: digest.duration,
    filesModified: digest.filesModified,
    filesRead: digest.filesRead,
    concepts: digest.concepts,
  };

  const body = `## Resumen
${digest.summary}

## Qué se hizo
${digest.whatWasDone}

## Decisiones
${digest.decisions.map((d) => `- ${d}`).join("\n") || "_ninguna_"}

## Descubrimientos
${digest.discoveries.map((d) => `- ${d}`).join("\n") || "_ninguno_"}

## Problemas
${digest.problems.map((p) => `- ${p}`).join("\n") || "_ninguno_"}

## Prompt original
${digest.prompt}
`;

  const content = matter.stringify(body, frontmatter);
  await writeFile(filePath, content, "utf8");
  await rebuildDigestIndex(projectPath, digest.agentType);
  return fileName;
}

async function rebuildDigestIndex(projectPath: string, agentType: string): Promise<void> {
  const dir = sessionsPath(projectPath, agentType);
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return;
  }

  const mdFiles = files.filter((f) => f.endsWith(".md"));
  const entries: DigestIndexEntry[] = [];

  for (const file of mdFiles) {
    try {
      const raw = await readFile(join(dir, file), "utf8");
      const parsed = matter(raw);
      const fm = parsed.data;
      entries.push({
        fileName: file,
        sessionId: String(fm.sessionId ?? ""),
        agentType: String(fm.agentType ?? agentType),
        summary: extractSummary(parsed.content),
        concepts: Array.isArray(fm.concepts) ? fm.concepts : [],
        filesModified: Array.isArray(fm.filesModified) ? fm.filesModified : [],
        timestamp: String(fm.date ?? ""),
        status: fm.status === "error" ? "error" : "success",
      });
    } catch {
      // skip unparseable files
    }
  }

  entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  await writeFile(join(dir, INDEX_FILE), JSON.stringify(entries, null, 2), "utf8");
}

export async function loadDigestIndex(projectPath: string, agentType: string): Promise<DigestIndexEntry[]> {
  try {
    const raw = await readFile(join(sessionsPath(projectPath, agentType), INDEX_FILE), "utf8");
    return JSON.parse(raw) as DigestIndexEntry[];
  } catch {
    return [];
  }
}

export async function loadAllDigestIndices(projectPath: string): Promise<DigestIndexEntry[]> {
  const baseDir = join(projectPath, WORKSPACE_BASE);
  let agents: string[];
  try {
    agents = await readdir(baseDir);
  } catch {
    return [];
  }

  const all: DigestIndexEntry[] = [];
  for (const agent of agents) {
    const entries = await loadDigestIndex(projectPath, agent);
    all.push(...entries);
  }

  all.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return all;
}

export async function searchDigests(projectPath: string, query: string, agentType?: string): Promise<DigestIndexEntry[]> {
  const entries = agentType
    ? await loadDigestIndex(projectPath, agentType)
    : await loadAllDigestIndices(projectPath);

  const q = query.toLowerCase();
  return entries.filter((e) => {
    const haystack = [
      e.summary,
      e.agentType,
      ...e.concepts,
      ...e.filesModified,
    ].join(" ").toLowerCase();
    return haystack.includes(q);
  });
}

export async function readDigest(projectPath: string, agentType: string, fileName: string): Promise<string | null> {
  try {
    const raw = await readFile(join(sessionsPath(projectPath, agentType), fileName), "utf8");
    const parsed = matter(raw);
    const fm = parsed.data;
    return `# Digest: ${fileName}\n\n**Agente:** ${fm.agentType}\n**Estado:** ${fm.status}\n**Fecha:** ${fm.date}\n**Duración:** ${fm.duration}ms\n\n${parsed.content}`;
  } catch {
    return null;
  }
}

export function formatDigestsForInjection(entries: DigestIndexEntry[], maxEntries = 5): string {
  if (entries.length === 0) return "";
  const top = entries.slice(0, maxEntries);
  const lines = top.map((e) => {
    const date = e.timestamp.slice(0, 10);
    const files = e.filesModified.map((f) => f.split("/").pop()).join(", ");
    return `- ${date}: ${e.summary} [${files}]`;
  });
  return `## Sesiones recientes\n${lines.join("\n")}`;
}

export function formatDigestForNotification(digest: SessionDigest): string {
  const lines: string[] = [
    `Agente: ${digest.agentType}`,
    `Estado: ${digest.status}`,
    `Resumen: ${digest.summary}`,
  ];
  if (digest.filesModified.length > 0) {
    lines.push(`Archivos: ${digest.filesModified.join(", ")}`);
  }
  if (digest.decisions.length > 0) {
    lines.push(`Decisiones: ${digest.decisions.join("; ")}`);
  }
  return lines.join("\n");
}
