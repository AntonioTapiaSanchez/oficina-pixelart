import { describe, it, expect } from "vitest";
import { extractVoicePhrase, shouldSynthesize } from "../src/voice-synthesis.js";

describe("extractVoicePhrase", () => {
  it("extracts voice text from a response", () => {
    const response = `Aquí están los resultados del análisis.

\`\`\`sprite
Investigando el caso...
\`\`\`

\`\`\`voice
Jefe, revisé el flujo de login y encontré tres variantes. ¿Quieres que profundice?
\`\`\``;
    expect(extractVoicePhrase(response)).toBe(
      "Jefe, revisé el flujo de login y encontré tres variantes. ¿Quieres que profundice?"
    );
  });

  it("returns null when no voice block exists", () => {
    expect(extractVoicePhrase("Just a regular response.")).toBeNull();
  });

  it("returns null for empty voice blocks", () => {
    expect(extractVoicePhrase("```voice\n\n```")).toBeNull();
  });
});

describe("shouldSynthesize", () => {
  it("returns true when voice block exists", () => {
    expect(shouldSynthesize("text\n```voice\nHola jefe\n```")).toBe(true);
  });

  it("returns false when no voice block", () => {
    expect(shouldSynthesize("just text without voice block")).toBe(false);
  });
});
