import { describe, it, expect, beforeEach } from "vitest";
import { getProject, setProject, removeProject, getAllProjects, updateProjectAgentState } from "../src/state.js";

describe("multi-project state", () => {
  beforeEach(() => {
    for (const p of getAllProjects()) removeProject(p.path);
  });

  it("setProject and getProject round-trip", () => {
    setProject({ path: "/tmp/a", name: "A", agents: new Map(), watcher: null });
    expect(getProject("/tmp/a")).not.toBeNull();
    expect(getProject("/tmp/a")!.name).toBe("A");
  });

  it("getAllProjects returns all", () => {
    setProject({ path: "/a", name: "A", agents: new Map(), watcher: null });
    setProject({ path: "/b", name: "B", agents: new Map(), watcher: null });
    expect(getAllProjects()).toHaveLength(2);
  });

  it("removeProject removes specific", () => {
    setProject({ path: "/a", name: "A", agents: new Map(), watcher: null });
    setProject({ path: "/b", name: "B", agents: new Map(), watcher: null });
    removeProject("/a");
    expect(getAllProjects()).toHaveLength(1);
    expect(getProject("/a")).toBeNull();
  });

  it("updateProjectAgentState updates in specific project", () => {
    const agents = new Map();
    agents.set("a1", { id: "a1", name: "A", state: "idle", personality: "", role: "", spriteKey: "" });
    setProject({ path: "/a", name: "A", agents, watcher: null });
    expect(updateProjectAgentState("/a", "a1", "working")).toBe(true);
    expect(getProject("/a")!.agents.get("a1")!.state).toBe("working");
  });
});
