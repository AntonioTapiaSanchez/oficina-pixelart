import type { MemoryFile } from "@oficina/shared";
import { basename } from "node:path";
import { formatDigestsForInjection, type DigestIndexEntry } from "./session-digest.js";

// Increased budget: ~2000 tokens (was ~1500)
const MAX_BUDGET_CHARS = 8000;

interface MemorySection {
  header: string;
  content: string;
  priority: number;
}

export function buildMemoryBlock(
  globalFiles: MemoryFile[],
  agentMemory: MemoryFile | null,
  workspaceSections?: Array<{ id: string; label: string }>,
  workspaceContext?: string,
  recentDigests?: DigestIndexEntry[],
): string {
  const hasAnything = globalFiles.length > 0 || agentMemory ||
    (workspaceSections && workspaceSections.length > 0) ||
    workspaceContext ||
    (recentDigests && recentDigests.length > 0);

  if (!hasAnything) return "";

  const sections: MemorySection[] = [];

  // Priority 1: Agent memory — what this agent knows
  if (agentMemory) {
    const agentId = basename(agentMemory.filename, ".md");
    sections.push({
      header: `## Your Memory (${agentId})`,
      content: agentMemory.content,
      priority: 1,
    });
  }

  // Priority 2: Session digests — what this agent (and team) did recently
  if (recentDigests && recentDigests.length > 0) {
    const digestText = formatDigestsForInjection(recentDigests, 5);
    if (digestText) {
      sections.push({
        header: "",
        content: digestText + "\n\nANTES de investigar el proyecto, revisa las sesiones anteriores. Si ya investigaste algo similar, NO repitas — construye sobre lo anterior. Si necesitas más detalle: usa searchWorkspaceKnowledge.",
        priority: 2,
      });
    }
  }

  // Priority 3: Project context + Decisions (merged, both important)
  const project = globalFiles.find((f) => f.category === "project");
  const decisions = globalFiles.find((f) => f.category === "decisions");
  const merged: string[] = [];
  if (decisions && decisions.content.trim()) merged.push(`### Decisions\n${decisions.content}`);
  if (project && project.content.trim()) merged.push(`### Project\n${project.content}`);
  if (merged.length > 0) {
    sections.push({
      header: "## Project Context",
      content: merged.join("\n\n"),
      priority: 3,
    });
  }

  // Priority 4: User preferences
  const prefs = globalFiles.find((f) => f.category === "preferences");
  if (prefs && prefs.content.trim()) {
    sections.push({
      header: "## User Preferences",
      content: prefs.content,
      priority: 4,
    });
  }

  // Priority 5: Condensed workspace instructions
  if (workspaceSections && workspaceSections.length > 0) {
    const sectionList = workspaceSections.map((s) => s.id).join(", ");
    sections.push({
      header: "## Workspace",
      content: `Usa \`saveWorkspaceArtifact(section, title, type, content)\` para guardar trabajo.\nSecciones: ${sectionList}. SIEMPRE guarda al menos un reporte en "reports" al finalizar.`,
      priority: 5,
    });
  }

  if (sections.length === 0) return "";

  sections.sort((a, b) => a.priority - b.priority);

  let totalChars = 0;
  const included: string[] = [];

  for (const section of sections) {
    const sectionText = section.header ? `${section.header}\n${section.content}` : section.content;
    if (totalChars + sectionText.length <= MAX_BUDGET_CHARS) {
      included.push(sectionText);
      totalChars += sectionText.length;
    } else {
      const remaining = MAX_BUDGET_CHARS - totalChars;
      if (remaining > 100) {
        const body = section.header ? section.content : sectionText;
        const prefix = section.header || "";
        const truncated = body.slice(0, remaining - prefix.length - 20);
        const lastNewline = truncated.lastIndexOf("\n");
        const cleanTruncated = lastNewline > 0 ? truncated.slice(0, lastNewline) : truncated;
        included.push(`${prefix}${prefix ? "\n" : ""}${cleanTruncated}\n[...truncated]`);
      }
      break;
    }
  }

  return included.join("\n\n");
}
