import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, rmSync } from "fs";
import { join } from "path";
import {
  buildDigestPrompt,
  parseDigestResponse,
  saveDigest,
  loadDigestIndex,
  searchDigests,
  formatDigestsForInjection,
  formatDigestForNotification,
  type SessionDigest,
  type DigestIndexEntry,
} from "../../src/engine/session-digest.js";

const TMP = join(import.meta.dirname, "__tmp_digest__");

beforeEach(() => {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
});

afterEach(() => {
  rmSync(TMP, { recursive: true, force: true });
});

describe("session-digest", () => {
  describe("buildDigestPrompt", () => {
    it("includes agent type, prompt, and conversation messages", () => {
      const prompt = buildDigestPrompt(
        "fiado-creation",
        "Add email validation to RegisterForm",
        [
          { role: "user", content: "Add email validation" },
          { role: "assistant", content: "I'll add RFC 5322 validation to RegisterForm.tsx" },
        ],
      );
      expect(prompt).toContain("fiado-creation");
      expect(prompt).toContain("Add email validation");
      expect(prompt).toContain("RFC 5322");
    });

    it("limits conversation to last 30 messages", () => {
      const messages = Array.from({ length: 50 }, (_, i) => ({
        role: i % 2 === 0 ? "user" : "assistant",
        content: `Message ${i}`,
      }));
      const prompt = buildDigestPrompt("test-runner", "Run tests", messages);
      expect(prompt).not.toContain("Message 0");
      expect(prompt).toContain("Message 49");
    });
  });

  describe("parseDigestResponse", () => {
    it("parses a valid JSON response into SessionDigest", () => {
      const response = JSON.stringify({
        summary: "Added email validation with RFC 5322",
        whatWasDone: "Implemented email regex validation in RegisterForm",
        decisions: ["Used react-hook-form existing hook"],
        discoveries: ["Backend expects RFC 5322 format"],
        filesModified: ["src/components/RegisterForm.tsx"],
        filesRead: ["src/types/user.ts"],
        concepts: ["validation", "email", "react-hook-form"],
        problems: [],
      });
      const digest = parseDigestResponse(response, "sess-123", "fiado-creation", "Add email validation", 45000);
      expect(digest).not.toBeNull();
      expect(digest!.summary).toBe("Added email validation with RFC 5322");
      expect(digest!.sessionId).toBe("sess-123");
      expect(digest!.agentType).toBe("fiado-creation");
      expect(digest!.filesModified).toEqual(["src/components/RegisterForm.tsx"]);
      expect(digest!.status).toBe("success");
      expect(digest!.duration).toBe(45000);
    });

    it("returns null for invalid JSON", () => {
      const digest = parseDigestResponse("not json", "s", "a", "p", 0);
      expect(digest).toBeNull();
    });

    it("returns null for JSON missing required fields", () => {
      const digest = parseDigestResponse(
        JSON.stringify({ summary: "ok" }),
        "s", "a", "p", 0,
      );
      expect(digest).toBeNull();
    });
  });
});

describe("saveDigest", () => {
  it("saves digest as markdown with frontmatter and rebuilds index", async () => {
    const digest: SessionDigest = {
      sessionId: "sess-001", agentType: "fiado-creation",
      prompt: "Add email validation", status: "success",
      summary: "Added email validation with RFC 5322",
      whatWasDone: "Implemented validation in RegisterForm",
      decisions: ["Used react-hook-form"], discoveries: ["Backend expects RFC 5322"],
      filesModified: ["src/RegisterForm.tsx"], filesRead: ["src/types/user.ts"],
      concepts: ["validation", "email"], problems: [],
      duration: 45000, timestamp: "2026-04-15T10:30:00.000Z",
    };
    const fileName = await saveDigest(TMP, digest);
    expect(fileName).toContain("fiado-creation");
    expect(fileName).toContain(".md");
    const index = await loadDigestIndex(TMP, "fiado-creation");
    expect(index).toHaveLength(1);
    expect(index[0].summary).toBe("Added email validation with RFC 5322");
    expect(index[0].concepts).toEqual(["validation", "email"]);
  });
});

describe("searchDigests", () => {
  it("finds digests matching keyword in summary or concepts", async () => {
    const d1: SessionDigest = {
      sessionId: "s1", agentType: "fiado-creation", prompt: "p1", status: "success",
      summary: "Added email validation", whatWasDone: "w1",
      decisions: [], discoveries: [], filesModified: [], filesRead: [],
      concepts: ["validation", "email"], problems: [], duration: 1000,
      timestamp: "2026-04-15T09:00:00.000Z",
    };
    const d2: SessionDigest = {
      sessionId: "s2", agentType: "fiado-creation", prompt: "p2", status: "success",
      summary: "Refactored auth module", whatWasDone: "w2",
      decisions: [], discoveries: [], filesModified: [], filesRead: [],
      concepts: ["auth", "refactoring"], problems: [], duration: 2000,
      timestamp: "2026-04-15T10:00:00.000Z",
    };
    await saveDigest(TMP, d1);
    await saveDigest(TMP, d2);
    const results = await searchDigests(TMP, "email");
    expect(results).toHaveLength(1);
    expect(results[0].summary).toContain("email");
  });
});

describe("formatDigestsForInjection", () => {
  it("formats digests as compact injection text", () => {
    const entries: DigestIndexEntry[] = [{
      fileName: "2026-04-15-fiado-creation-s1.md",
      sessionId: "s1", agentType: "fiado-creation",
      summary: "Added email validation with RFC 5322",
      concepts: ["validation", "email"],
      filesModified: ["src/RegisterForm.tsx"],
      timestamp: "2026-04-15T10:30:00.000Z", status: "success",
    }];
    const text = formatDigestsForInjection(entries);
    expect(text).toContain("Added email validation");
    expect(text).toContain("RegisterForm.tsx");
  });

  it("returns empty string for empty array", () => {
    expect(formatDigestsForInjection([])).toBe("");
  });
});

describe("formatDigestForNotification", () => {
  it("formats a digest for CLI notification", () => {
    const digest: SessionDigest = {
      sessionId: "s1", agentType: "fiado-creation", prompt: "p", status: "success",
      summary: "Added email validation", whatWasDone: "w",
      decisions: ["Used react-hook-form"], discoveries: [],
      filesModified: ["src/RegisterForm.tsx"], filesRead: [],
      concepts: [], problems: [], duration: 1000, timestamp: "2026-04-15T10:00:00Z",
    };
    const text = formatDigestForNotification(digest);
    expect(text).toContain("fiado-creation");
    expect(text).toContain("Added email validation");
    expect(text).toContain("RegisterForm.tsx");
  });
});
