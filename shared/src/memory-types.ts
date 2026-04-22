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
