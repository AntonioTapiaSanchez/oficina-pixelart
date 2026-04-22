import { describe, it, expect } from "vitest";
import { parseEnhancedStatus } from "../src/git-staging-routes.js";

describe("parseEnhancedStatus", () => {
  it("separates staged, unstaged, untracked, and conflicts", () => {
    const porcelain = [
      "M  staged-mod.ts",       // index=M, worktree=space → staged
      " M unstaged-mod.ts",     // index=space, worktree=M → unstaged
      "A  staged-new.ts",       // index=A, worktree=space → staged (new file)
      "?? untracked.ts",        // untracked
      "UU conflict.ts",         // both modified conflict
      "MM both-mod.ts",         // staged AND unstaged
      "D  staged-del.ts",       // staged deletion
      " D unstaged-del.ts",     // unstaged deletion
      "AA both-added.ts",       // both-added conflict
      "AU added-us.ts",         // added by us conflict
    ].join("\n");
    const result = parseEnhancedStatus(porcelain);

    // Staged
    expect(result.staged).toContainEqual({ path: "staged-mod.ts", status: "M", staged: true });
    expect(result.staged).toContainEqual({ path: "staged-new.ts", status: "A", staged: true });
    expect(result.staged).toContainEqual({ path: "both-mod.ts", status: "M", staged: true });
    expect(result.staged).toContainEqual({ path: "staged-del.ts", status: "D", staged: true });

    // Unstaged
    expect(result.unstaged).toContainEqual({ path: "unstaged-mod.ts", status: "M", staged: false });
    expect(result.unstaged).toContainEqual({ path: "both-mod.ts", status: "M", staged: false });
    expect(result.unstaged).toContainEqual({ path: "unstaged-del.ts", status: "D", staged: false });

    // Untracked
    expect(result.untracked).toContainEqual({ path: "untracked.ts", status: "?", staged: false });

    // Conflicts (UU, AA, DD, AU, UA, DU, UD)
    expect(result.conflicts).toContainEqual({ path: "conflict.ts", status: "UU", staged: false });
    expect(result.conflicts).toContainEqual({ path: "both-added.ts", status: "AA", staged: false });
    expect(result.conflicts).toContainEqual({ path: "added-us.ts", status: "AU", staged: false });
  });

  it("handles empty status", () => {
    const result = parseEnhancedStatus("");
    expect(result.staged).toEqual([]);
    expect(result.unstaged).toEqual([]);
    expect(result.untracked).toEqual([]);
    expect(result.conflicts).toEqual([]);
  });

  it("handles renamed files", () => {
    const porcelain = "R  old.ts -> new.ts";
    const result = parseEnhancedStatus(porcelain);
    expect(result.staged).toContainEqual({ path: "old.ts -> new.ts", status: "R", staged: true });
  });
});
