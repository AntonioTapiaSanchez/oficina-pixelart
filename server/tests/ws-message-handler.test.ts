import { describe, it, expect, vi } from "vitest";
import { routeWSMessage } from "../src/ws-message-router.js";

describe("routeWSMessage", () => {
  it("routes voice:audio-end to voice handler", () => {
    const voiceHandler = vi.fn();
    const handlers = { voice: voiceHandler };
    const msg = JSON.stringify({ type: "voice:audio-end", targetChat: "cli" });
    routeWSMessage(msg, handlers);
    expect(voiceHandler).toHaveBeenCalledWith({ type: "voice:audio-end", targetChat: "cli" });
  });

  it("routes voice:speech-skip to voice handler", () => {
    const voiceHandler = vi.fn();
    const handlers = { voice: voiceHandler };
    const msg = JSON.stringify({ type: "voice:speech-skip", agentId: "test" });
    routeWSMessage(msg, handlers);
    expect(voiceHandler).toHaveBeenCalledWith({ type: "voice:speech-skip", agentId: "test" });
  });

  it("ignores unknown message types", () => {
    const voiceHandler = vi.fn();
    const handlers = { voice: voiceHandler };
    const msg = JSON.stringify({ type: "unknown:event" });
    routeWSMessage(msg, handlers);
    expect(voiceHandler).not.toHaveBeenCalled();
  });
});
