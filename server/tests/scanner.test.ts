import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, writeFileSync, rmSync } from "fs";
import { join } from "path";
import { scanProject } from "../src/scanner.js";

const TMP = join(import.meta.dirname, "__tmp_scan__");

beforeEach(() => {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(join(TMP, ".claude", "agents"), { recursive: true });
});

afterEach(() => {
  rmSync(TMP, { recursive: true, force: true });
});

describe("scanProject", () => {
  it("discovers agents from .claude/agents/*.md", async () => {
    writeFileSync(
      join(TMP, ".claude", "agents", "test-generator.md"),
      "---\ndescription: Generates tests\n---\nContent here",
    );
    const agents = await scanProject(TMP);
    expect(agents).toHaveLength(1);
    expect(agents[0].id).toBe("test-generator");
    expect(agents[0].name).toBe("El Cientifico");
    expect(agents[0].role).toBe("Generates tests");
  });

  it("returns empty array for project with no agents dir", async () => {
    rmSync(join(TMP, ".claude"), { recursive: true, force: true });
    const agents = await scanProject(TMP);
    expect(agents).toEqual([]);
  });

  it("assigns generic personality to unknown agents", async () => {
    writeFileSync(
      join(TMP, ".claude", "agents", "custom-agent.md"),
      "---\ndescription: Does custom stuff\n---\n",
    );
    const agents = await scanProject(TMP);
    expect(agents[0].spriteKey).toBe("generic");
  });
});
