import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "fs";
import { join } from "path";
import {
  categorizeAgent,
  getDefaultSections,
  initWorkspace,
  readWorkspaceMeta,
  listSectionFiles,
  readArtifact,
  saveArtifact,
  createSection,
  deleteArtifact,
  getWorkspaceStats,
  buildWorkspaceInstructions,
  type AgentCategory,
} from "../src/workspace-manager.js";

const TMP = join(import.meta.dirname, "__tmp_workspace__");

beforeEach(() => {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
});

afterEach(() => {
  rmSync(TMP, { recursive: true, force: true });
});

// ─── Categorization ────────────────────────────────────────

describe("categorizeAgent", () => {
  it("categorizes debug/sentry/error agents as Debugging", () => {
    expect(categorizeAgent("test-debugger")).toBe("Debugging");
    expect(categorizeAgent("sentry-analyst")).toBe("Debugging");
    expect(categorizeAgent("error-handler")).toBe("Debugging");
  });

  it("categorizes test/runner/spec/e2e agents as Testing", () => {
    expect(categorizeAgent("test-generator")).toBe("Testing");
    expect(categorizeAgent("test-runner")).toBe("Testing");
    expect(categorizeAgent("spec-writer")).toBe("Testing");
    expect(categorizeAgent("e2e-validator")).toBe("Testing");
  });

  it("categorizes creat/refactor/build agents as Desarrollo", () => {
    expect(categorizeAgent("fiado-creation")).toBe("Desarrollo");
    expect(categorizeAgent("fiado-refactoring")).toBe("Desarrollo");
    expect(categorizeAgent("build-agent")).toBe("Desarrollo");
  });

  it("categorizes analy/flow/doc agents as Analisis", () => {
    expect(categorizeAgent("flow-analyzer")).toBe("Analisis");
    expect(categorizeAgent("flow-docs")).toBe("Analisis");
    expect(categorizeAgent("doc-generator")).toBe("Analisis");
  });

  it("categorizes unknown agents as General", () => {
    expect(categorizeAgent("random-agent")).toBe("General");
    expect(categorizeAgent("helper")).toBe("General");
  });
});

// ─── Default Sections ──────────────────────────────────────

describe("getDefaultSections", () => {
  it("returns correct sections for Analisis", () => {
    const sections = getDefaultSections("Analisis");
    const ids = sections.map((s) => s.id);
    expect(ids).toEqual(["reports", "flows", "references", "notes"]);
    expect(sections.every((s) => s.auto === true)).toBe(true);
  });

  it("returns correct sections for Testing", () => {
    const sections = getDefaultSections("Testing");
    const ids = sections.map((s) => s.id);
    expect(ids).toEqual(["reports", "test-plans", "coverage", "notes"]);
  });

  it("returns correct sections for Debugging", () => {
    const sections = getDefaultSections("Debugging");
    const ids = sections.map((s) => s.id);
    expect(ids).toEqual(["reports", "incidents", "root-causes", "notes"]);
  });

  it("returns correct sections for Desarrollo", () => {
    const sections = getDefaultSections("Desarrollo");
    const ids = sections.map((s) => s.id);
    expect(ids).toEqual(["reports", "artifacts", "patterns", "notes"]);
  });

  it("returns correct sections for General", () => {
    const sections = getDefaultSections("General");
    const ids = sections.map((s) => s.id);
    expect(ids).toEqual(["reports", "artifacts", "references", "notes"]);
  });
});

// ─── Workspace Init ────────────────────────────────────────

describe("initWorkspace", () => {
  it("creates workspace directories and _meta.json", async () => {
    await initWorkspace(TMP, "test-runner");
    const wsPath = join(TMP, ".claude", "oficina", "workspaces", "test-runner");
    expect(existsSync(wsPath)).toBe(true);
    expect(existsSync(join(wsPath, "_meta.json"))).toBe(true);
    expect(existsSync(join(wsPath, "reports"))).toBe(true);
    expect(existsSync(join(wsPath, "test-plans"))).toBe(true);
    expect(existsSync(join(wsPath, "coverage"))).toBe(true);
    expect(existsSync(join(wsPath, "notes"))).toBe(true);
  });

  it("does not overwrite existing _meta.json", async () => {
    await initWorkspace(TMP, "test-runner");
    const metaPath = join(TMP, ".claude", "oficina", "workspaces", "test-runner", "_meta.json");
    const original = readFileSync(metaPath, "utf-8");

    // Wait a tick so timestamp would differ
    await new Promise((r) => setTimeout(r, 10));
    await initWorkspace(TMP, "test-runner");
    const after = readFileSync(metaPath, "utf-8");
    expect(after).toBe(original);
  });
});

// ─── Read Meta ─────────────────────────────────────────────

describe("readWorkspaceMeta", () => {
  it("returns null for non-existent workspace", async () => {
    const meta = await readWorkspaceMeta(TMP, "nonexistent");
    expect(meta).toBeNull();
  });

  it("returns meta after init", async () => {
    await initWorkspace(TMP, "flow-analyzer");
    const meta = await readWorkspaceMeta(TMP, "flow-analyzer");
    expect(meta).not.toBeNull();
    expect(meta!.agentType).toBe("flow-analyzer");
    expect(meta!.sections.length).toBeGreaterThan(0);
  });
});

// ─── Save & Read Artifact ──────────────────────────────────

describe("saveArtifact / readArtifact", () => {
  it("saves and reads an artifact with frontmatter", async () => {
    await initWorkspace(TMP, "test-runner");
    const fileName = await saveArtifact(
      TMP, "test-runner", "reports",
      "Test Results", "report", "All tests passed.",
      { session: "abc-123", trigger: "PostToolUse:Bash" },
    );

    expect(fileName).toMatch(/^\d{4}-\d{2}-\d{2}-test-results\.md$/);

    const artifact = await readArtifact(TMP, "test-runner", "reports", fileName);
    expect(artifact).not.toBeNull();
    expect(artifact!.title).toBe("Test Results");
    expect(artifact!.type).toBe("report");
    expect(artifact!.agent).toBe("test-runner");
    expect(artifact!.session).toBe("abc-123");
    expect(artifact!.trigger).toBe("PostToolUse:Bash");
    expect(artifact!.content).toBe("All tests passed.");
  });
});

// ─── List Section Files ────────────────────────────────────

describe("listSectionFiles", () => {
  it("returns empty array for empty section", async () => {
    await initWorkspace(TMP, "test-runner");
    const files = await listSectionFiles(TMP, "test-runner", "reports");
    expect(files).toEqual([]);
  });

  it("lists files with metadata after saving", async () => {
    await initWorkspace(TMP, "test-runner");
    await saveArtifact(TMP, "test-runner", "reports", "Report A", "report", "Content A");
    await saveArtifact(TMP, "test-runner", "reports", "Report B", "report", "Content B");

    const files = await listSectionFiles(TMP, "test-runner", "reports");
    expect(files).toHaveLength(2);
    expect(files[0].fileName).toMatch(/\.md$/);
    expect(files[0].title).toBeDefined();
  });
});

// ─── Delete Artifact ───────────────────────────────────────

describe("deleteArtifact", () => {
  it("deletes an existing artifact", async () => {
    await initWorkspace(TMP, "test-runner");
    const fileName = await saveArtifact(TMP, "test-runner", "reports", "To Delete", "report", "bye");
    await deleteArtifact(TMP, "test-runner", "reports", fileName);
    const artifact = await readArtifact(TMP, "test-runner", "reports", fileName);
    expect(artifact).toBeNull();
  });
});

// ─── Create Section ────────────────────────────────────────

describe("createSection", () => {
  it("creates a new section directory and updates meta", async () => {
    await initWorkspace(TMP, "test-runner");
    await createSection(TMP, "test-runner", "custom", "Custom Section");
    const meta = await readWorkspaceMeta(TMP, "test-runner");
    const ids = meta!.sections.map((s) => s.id);
    expect(ids).toContain("custom");

    const sectionDir = join(TMP, ".claude", "oficina", "workspaces", "test-runner", "custom");
    expect(existsSync(sectionDir)).toBe(true);
  });
});

// ─── Workspace Stats ───────────────────────────────────────

describe("getWorkspaceStats", () => {
  it("returns artifact counts per section", async () => {
    await initWorkspace(TMP, "test-runner");
    await saveArtifact(TMP, "test-runner", "reports", "R1", "report", "c1");
    await saveArtifact(TMP, "test-runner", "reports", "R2", "report", "c2");
    await saveArtifact(TMP, "test-runner", "notes", "N1", "note", "c3");

    const stats = await getWorkspaceStats(TMP, "test-runner");
    expect(stats["reports"]).toBe(2);
    expect(stats["notes"]).toBe(1);
    expect(stats["test-plans"]).toBe(0);
    expect(stats["coverage"]).toBe(0);
  });
});

// ─── Build Instructions ────────────────────────────────────

describe("buildWorkspaceInstructions", () => {
  it("returns a non-empty string with agent type and sections", () => {
    const sections = getDefaultSections("Testing");
    const instructions = buildWorkspaceInstructions("test-runner", sections);
    expect(instructions).toContain("test-runner");
    expect(instructions).toContain("reports");
    expect(instructions).toContain("test-plans");
  });
});
