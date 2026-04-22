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
    return [];
  }
}
