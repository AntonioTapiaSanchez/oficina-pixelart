import { describe, it, expect } from "vitest";
import { classifyPriority, isVoiceEnabledForChat } from "../src/voice-manager.js";

describe("classifyPriority", () => {
  it("classifies approval-like text as approval", () => {
    expect(classifyPriority("Necesito tu permiso para crear un archivo")).toBe("approval");
  });
  it("classifies error text as error", () => {
    expect(classifyPriority("Error: build failed with exit code 1")).toBe("error");
  });
  it("classifies completion text as completion", () => {
    expect(classifyPriority("Done. All 47 tests passing.")).toBe("completion");
  });
  it("defaults to explanation", () => {
    expect(classifyPriority("The login flow has three variants")).toBe("explanation");
  });
});

describe("isVoiceEnabledForChat", () => {
  it("uses per-chat override when present", () => {
    const config = { globalEnabled: true, perChat: { agent1: false }, volume: 0.8, speed: 1, pushToTalkKey: "Ctrl+Space" };
    expect(isVoiceEnabledForChat(config, "agent1")).toBe(false);
  });
  it("falls back to global when no per-chat override", () => {
    const config = { globalEnabled: true, perChat: {}, volume: 0.8, speed: 1, pushToTalkKey: "Ctrl+Space" };
    expect(isVoiceEnabledForChat(config, "agent1")).toBe(true);
  });
});
