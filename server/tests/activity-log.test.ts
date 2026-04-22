import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { writeEntry, readLog, generateDigest } from "../src/activity-log.js";
import { rm } from "fs/promises";
import { join } from "path";

const TEST_DATA_DIR = join(import.meta.dirname, "../.test-data");

describe("activity-log", () => {
  beforeEach(async () => { await rm(TEST_DATA_DIR, { recursive: true, force: true }); });
  afterEach(async () => { await rm(TEST_DATA_DIR, { recursive: true, force: true }); });

  it("writes and reads a single entry", async () => {
    const entry = { actor: "test-agent", type: "report" as const, summary: "Test report", status: "success" as const };
    await writeEntry(entry, TEST_DATA_DIR);
    const log = await readLog(undefined, TEST_DATA_DIR);
    expect(log).toHaveLength(1);
    expect(log[0].actor).toBe("test-agent");
    expect(log[0].summary).toBe("Test report");
    expect(log[0].ts).toBeDefined();
  });

  it("writes multiple entries and reads in order", async () => {
    await writeEntry({ actor: "a", type: "dispatch" as const, summary: "First" }, TEST_DATA_DIR);
    await writeEntry({ actor: "b", type: "report" as const, summary: "Second" }, TEST_DATA_DIR);
    const log = await readLog(undefined, TEST_DATA_DIR);
    expect(log).toHaveLength(2);
    expect(log[0].summary).toBe("First");
    expect(log[1].summary).toBe("Second");
  });

  it("generates a digest with max entries", async () => {
    for (let i = 0; i < 25; i++) {
      await writeEntry({ actor: "a", type: "report" as const, summary: `Entry ${i}` }, TEST_DATA_DIR);
    }
    const digest = await generateDigest(24, undefined, TEST_DATA_DIR);
    const lines = digest.split("\n").filter(l => l.startsWith("["));
    expect(lines.length).toBeLessThanOrEqual(21); // 20 entries + possible overflow line
  });

  it("reads log for a specific date returns empty for nonexistent", async () => {
    await writeEntry({ actor: "a", type: "report" as const, summary: "Today" }, TEST_DATA_DIR);
    const log = await readLog("2020-01-01", TEST_DATA_DIR);
    expect(log).toHaveLength(0);
  });

  it("includes pending items in digest", async () => {
    await writeEntry({ actor: "agent", type: "agent-cancelled" as const, summary: "Cancelled", status: "cancelled", pending: ["finish auth"] }, TEST_DATA_DIR);
    const digest = await generateDigest(8, undefined, TEST_DATA_DIR);
    expect(digest).toContain("Cancelled");
    expect(digest).toContain("pendiente: finish auth");
  });
});
