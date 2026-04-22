import { describe, it, expect } from "vitest";
import { buildMemoryBlock } from "../../src/engine/memory-injector.js";
import type { MemoryFile } from "@oficina/shared";
import type { DigestIndexEntry } from "../../src/engine/session-digest.js";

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
    expect(block).toContain("Uses React 19");
    expect(block).toContain("Chose Zustand");
    expect(block).toContain("No semicolons");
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

  it("includes session digests when provided", () => {
    const files: MemoryFile[] = [
      { category: "project", filename: "project.md", content: "Short project info", updatedAt: "" },
    ];
    const digests: DigestIndexEntry[] = [
      {
        fileName: "2026-04-15-test.md", sessionId: "s1", agentType: "fiado-creation",
        summary: "Added email validation with RFC 5322",
        concepts: ["validation"], filesModified: ["RegisterForm.tsx"],
        timestamp: "2026-04-15T10:00:00Z", status: "success",
      },
    ];

    const block = buildMemoryBlock(files, null, undefined, undefined, digests);
    expect(block).toContain("Sesiones recientes");
    expect(block).toContain("Added email validation");
  });

  it("prioritizes agent memory and digests over project memory", () => {
    const longProject = "P".repeat(7000);
    const files: MemoryFile[] = [
      { category: "project", filename: "project.md", content: longProject, updatedAt: "" },
    ];
    const agentMemory: MemoryFile = {
      category: "agent", filename: "agents/x.md", content: "Agent critical knowledge", updatedAt: "",
    };
    const digests: DigestIndexEntry[] = [
      {
        fileName: "d.md", sessionId: "s", agentType: "x",
        summary: "Important recent session work",
        concepts: ["key"], filesModified: ["file.ts"],
        timestamp: "2026-04-15T10:00:00Z", status: "success",
      },
    ];

    const block = buildMemoryBlock(files, agentMemory, undefined, undefined, digests);
    expect(block).toContain("Agent critical knowledge");
    expect(block).toContain("Important recent session work");
    expect(block.length).toBeLessThanOrEqual(8000); // budget cap enforced
  });

  it("truncates when total exceeds budget", () => {
    const longContent = "A".repeat(7000);
    const files: MemoryFile[] = [
      { category: "project", filename: "project.md", content: longContent, updatedAt: "" },
      { category: "preferences", filename: "preferences.md", content: "Important pref", updatedAt: "" },
    ];
    const agentMemory: MemoryFile = {
      category: "agent", filename: "agents/x.md", content: "Agent knows things", updatedAt: "",
    };

    const block = buildMemoryBlock(files, agentMemory);
    expect(block).toContain("Agent knows things");
    expect(block).toContain("Important pref");
    expect(block.length).toBeLessThanOrEqual(8000);
  });

  it("returns empty string when no memory exists", () => {
    const block = buildMemoryBlock([], null);
    expect(block).toBe("");
  });

  it("includes condensed workspace instructions", () => {
    const sections = [
      { id: "reports", label: "Reportes" },
      { id: "notes", label: "Notas" },
    ];
    const block = buildMemoryBlock([], null, sections as any);
    expect(block).toContain("saveWorkspaceArtifact");
    expect(block).toContain("reports");
  });
});
