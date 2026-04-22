import { describe, it, expect } from "vitest";
import {
  parseExtractionResponse,
  buildExtractionPrompt,
} from "../../src/engine/learning-extractor.js";

describe("learning-extractor", () => {
  describe("buildExtractionPrompt", () => {
    it("includes conversation summary and existing memory", () => {
      const prompt = buildExtractionPrompt(
        "flow-analyzer",
        "Analyzed the auth module",
        [{ role: "user", content: "Analyze auth" }, { role: "assistant", content: "The auth module uses JWT..." }],
        "# Project Memory\nUses React 19",
      );
      expect(prompt).toContain("flow-analyzer");
      expect(prompt).toContain("auth");
      expect(prompt).toContain("Uses React 19");
    });
  });

  describe("parseExtractionResponse", () => {
    it("parses JSON array of proposals from response", () => {
      const response = JSON.stringify([
        { category: "project", content: "Uses JWT for authentication" },
        { category: "agent", content: "Auth module is in src/auth/" },
      ]);
      const proposals = parseExtractionResponse(response, "flow-analyzer", "Flow Analyzer", "Analyze auth");
      expect(proposals).toHaveLength(2);
      expect(proposals[0].category).toBe("project");
      expect(proposals[0].targetFile).toBe("project.md");
      expect(proposals[0].content).toBe("Uses JWT for authentication");
      expect(proposals[1].category).toBe("agent");
      expect(proposals[1].targetFile).toBe("agents/flow-analyzer.md");
    });

    it("returns empty array for invalid JSON", () => {
      const proposals = parseExtractionResponse("not json", "a", "A", "p");
      expect(proposals).toEqual([]);
    });

    it("returns empty array for empty array response", () => {
      const proposals = parseExtractionResponse("[]", "a", "A", "p");
      expect(proposals).toEqual([]);
    });
  });
});
