import { describe, it, expect, afterEach } from "vitest";
import {
  createTerminal,
  getTerminal,
  listTerminals,
  destroyTerminal,
  destroyAllTerminals,
  isPtyAvailable,
} from "../src/pty-manager.js";

// Probe whether the current environment can actually allocate a PTY.
// In sandboxed CI/test environments, node-pty may load but posix_spawnp fails.
function probeCanSpawnPty(): boolean {
  if (!isPtyAvailable()) return false;
  try {
    const term = createTerminal({ name: "__probe__", createdBy: "test", cwd: "/tmp" });
    destroyTerminal(term.id);
    return true;
  } catch {
    return false;
  }
}

const canSpawnPty = probeCanSpawnPty();

afterEach(() => {
  destroyAllTerminals();
});

describe("pty-manager", () => {
  it("returns false when destroying non-existent terminal", () => {
    expect(destroyTerminal("nonexistent")).toBe(false);
  });

  it.skipIf(!canSpawnPty)("creates a terminal with unique ID", () => {
    const term = createTerminal({ name: "Test 1", createdBy: "user", cwd: "/tmp" });
    expect(term.id).toBeTruthy();
    expect(term.name).toBe("Test 1");
    expect(term.createdBy).toBe("user");
  });

  it.skipIf(!canSpawnPty)("lists active terminals", () => {
    createTerminal({ name: "T1", createdBy: "user", cwd: "/tmp" });
    createTerminal({ name: "T2", createdBy: "agent-abc", cwd: "/tmp" });
    const list = listTerminals();
    expect(list).toHaveLength(2);
    expect(list.map(t => t.name)).toEqual(["T1", "T2"]);
  });

  it.skipIf(!canSpawnPty)("destroys a terminal", () => {
    const term = createTerminal({ name: "T1", createdBy: "user", cwd: "/tmp" });
    const destroyed = destroyTerminal(term.id);
    expect(destroyed).toBe(true);
    expect(getTerminal(term.id)).toBeUndefined();
    expect(listTerminals()).toHaveLength(0);
  });

  it.skipIf(!canSpawnPty)("enforces max 10 terminals", () => {
    for (let i = 0; i < 10; i++) {
      createTerminal({ name: `T${i}`, createdBy: "user", cwd: "/tmp" });
    }
    expect(() => createTerminal({ name: "T11", createdBy: "user", cwd: "/tmp" }))
      .toThrow("Max terminals reached");
  });

  it.skipIf(!canSpawnPty)("stores scrollback buffer", async () => {
    const term = createTerminal({ name: "T1", createdBy: "user", cwd: "/tmp" });
    // PTY emits data on spawn (shell prompt)
    await new Promise(resolve => setTimeout(resolve, 500));
    const scroll = term.getScrollback();
    expect(scroll.length).toBeGreaterThan(0);
  });
});
