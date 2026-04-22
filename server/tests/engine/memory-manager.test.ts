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
  addPendingLearning,
  getPendingLearnings,
  approveLearning,
  discardLearning,
} from "../../src/engine/memory-manager.js";
import type { LearningProposal } from "@oficina/shared";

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
    addPendingLearning(projectPath, proposal);
    const pending = getPendingLearnings(projectPath);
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
    addPendingLearning(projectPath, proposal);
    await approveLearning(projectPath, "def456");
    expect(getPendingLearnings(projectPath)).toHaveLength(0);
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
    addPendingLearning(projectPath, proposal);
    discardLearning(projectPath, "ghi789");
    expect(getPendingLearnings(projectPath)).toHaveLength(0);
  });
});
