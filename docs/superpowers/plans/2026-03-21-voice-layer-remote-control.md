# Voice Layer + Remote Control Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add bidirectional voice interaction (agents speak summaries, user speaks commands) and secure remote access from any device.

**Architecture:** Two independent pillars built incrementally. Voice Layer adds a VoiceManager on the server that synthesizes verbal summaries via Claude Haiku, converts to speech via Chatterbox TTS sidecar, and streams audio to the client. Remote Control spawns a Cloudflare Tunnel child process and adapts the UI for mobile screens. Both features share the new bidirectional WebSocket infrastructure.

**Tech Stack:** Chatterbox-Multilingual TTS (Docker sidecar), Whisper.cpp via whisper-node (native addon), Cloudflare Tunnel (cloudflared binary), Web Audio API, AudioWorklet

**Spec:** `docs/superpowers/specs/2026-03-21-voice-layer-remote-control-design.md`

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `shared/src/voice-types.ts` | VoiceConfig, VoiceEvent, VoiceTranscription types |
| `server/src/voice-manager.ts` | Orchestrates STT + verbal synthesis + TTS pipeline |
| `server/src/voice-synthesis.ts` | Claude Haiku call to generate verbal summary from technical text |
| `server/src/tts-client.ts` | HTTP client for Chatterbox TTS API (text → audio) |
| `server/src/stt-handler.ts` | Whisper.cpp integration (audio PCM → text) |
| `server/src/tunnel-manager.ts` | Cloudflare Tunnel child process lifecycle |
| `server/src/voice-routes.ts` | REST endpoints for voice config and tunnel control |
| `server/src/role-auth.ts` | Role-based access middleware (viewer/controller from CF headers) |
| `server/src/ws-message-router.ts` | Routes incoming WS messages by type prefix |
| `server/tests/ws-message-handler.test.ts` | Tests for WS message routing |
| `client/src/components/VoiceToggle.tsx` | Global + per-chat voice on/off toggle button |
| `client/src/components/PushToTalk.tsx` | PTT button with AudioWorklet capture |
| `client/src/components/AudioPlayer.tsx` | Audio queue playback with priority, skip, subtitles |
| `client/src/components/SubtitleOverlay.tsx` | Verbal text subtitle display |
| `client/src/components/TunnelControl.tsx` | Tunnel start/stop button + QR code modal |
| `client/src/components/MobileLayout.tsx` | Bottom tab bar layout for small screens |
| `client/public/audio-capture-worklet.js` | AudioWorklet processor for 16kHz PCM capture (must be plain JS served statically for Vite compatibility) |
| `client/src/audio/audio-queue.ts` | Priority queue for audio playback management |
| `server/voices/` | Directory for agent voice reference WAV files (~10s each) |
| `server/tests/voice-synthesis.test.ts` | Tests for verbal synthesis logic |
| `server/tests/voice-manager.test.ts` | Tests for voice pipeline orchestration |
| `server/tests/tunnel-manager.test.ts` | Tests for tunnel lifecycle |
| `docker-compose.voice.yml` | Docker compose for Chatterbox TTS sidecar |

### Modified Files

| File | What Changes |
|------|-------------|
| `shared/src/index.ts` | Add `voice-types.ts` export |
| `shared/src/types.ts` | Add voice events to `WSEvent` union (lines 52-78) |
| `server/src/ws.ts` | Add `ws.on("message")` handler for bidirectional communication (lines 11-44) |
| `server/src/index.ts` | Register voice routes, SIGTERM/SIGINT handlers for tunnel cleanup (lines 10-17, 59-69) |
| `server/src/routes.ts` | Import and mount voice-routes |
| `server/src/agent-process.ts` | Hook voice synthesis after agent responses (after sprite phrase block, ~line 792+) |
| `server/src/cli.ts` | Hook voice synthesis after CLI responses (near `cli:result` broadcast, ~line 720-730) |
| `server/package.json` | Add whisper-node, qrcode, jsonwebtoken deps |
| `client/src/ws-client.ts` | Dynamic WS URL (line 24), handle voice events, send binary audio frames |
| `client/src/store.ts` | Add voiceConfig to state + persist, voice events |
| `client/src/components/Toolbar.tsx` | Add VoiceToggle and TunnelControl buttons |
| `client/src/components/StatusBar.tsx` | Add voice activity indicator |
| `client/src/components/ChatPanel.tsx` | Integrate AudioPlayer + SubtitleOverlay + per-chat voice toggle |
| `client/src/components/AgentTab.tsx` | Integrate AudioPlayer + SubtitleOverlay + per-chat voice toggle |
| `client/src/components/MainPanel.tsx` | Responsive layout detection, MobileLayout routing |
| `client/src/App.tsx` | Add PushToTalk floating button |

---

## Phase 1: TTS — Agents Speak

### Task 1: Shared Voice Types

**Files:**
- Create: `shared/src/voice-types.ts`
- Modify: `shared/src/index.ts`
- Modify: `shared/src/types.ts:52-78`

- [ ] **Step 1: Create voice-types.ts**

```typescript
// shared/src/voice-types.ts

export interface VoiceConfig {
  globalEnabled: boolean;
  perChat: Record<string, boolean>;
  volume: number;
  speed: number;
  pushToTalkKey: string;
}

export interface VoiceSpeechMeta {
  type: "voice:speech-meta";
  speechId: string;                // correlation ID to pair with binary audio frame
  agentId: string;
  chatId: string;
  text: string;
  duration: number;
  priority: "approval" | "error" | "completion" | "explanation";
}

export interface VoiceTranscription {
  type: "voice:transcription";
  text: string;
  confidence: number;
  lang: string;
}

export interface VoiceAudioEnd {
  type: "voice:audio-end";
  targetChat: string;
}

export interface VoiceSpeechSkip {
  type: "voice:speech-skip";
  agentId: string;
}

export type VoiceWSEvent =
  | VoiceSpeechMeta
  | VoiceTranscription
  | VoiceAudioEnd
  | VoiceSpeechSkip;

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  globalEnabled: false,
  perChat: {},
  volume: 0.8,
  speed: 1.0,
  pushToTalkKey: "Ctrl+Space",
};
```

- [ ] **Step 2: Add voice exports to shared/src/index.ts**

Add at the end of the barrel exports:

```typescript
export * from "./voice-types.js";
```

- [ ] **Step 3: Add voice events to WSEvent union in shared/src/types.ts**

Add these variants to the existing `WSEvent` union type (after the last existing variant, around line 78):

```typescript
  | { type: "voice:speech-meta"; agentId: string; chatId: string; text: string; duration: number; priority: "approval" | "error" | "completion" | "explanation" }
  | { type: "voice:transcription"; text: string; confidence: number; lang: string }
  | { type: "voice:config-changed"; config: import("./voice-types.js").VoiceConfig }
```

- [ ] **Step 4: Build shared package**

Run: `npm run build -w shared`
Expected: Clean compilation, no errors

- [ ] **Step 5: Commit**

```bash
git add shared/src/voice-types.ts shared/src/index.ts shared/src/types.ts
git commit -m "feat(shared): add voice layer types and WSEvent variants"
```

---

### Task 2: Bidirectional WebSocket Infrastructure

**Files:**
- Modify: `server/src/ws.ts:11-44`

- [ ] **Step 1: Write test for WS message routing**

Create `server/tests/ws-message-handler.test.ts`:

```typescript
import { describe, it, expect, vi } from "vitest";
import { routeWSMessage } from "../src/ws-message-router.js";

describe("routeWSMessage", () => {
  it("routes voice:audio-end to voice handler", () => {
    const voiceHandler = vi.fn();
    const handlers = { voice: voiceHandler };
    const msg = JSON.stringify({ type: "voice:audio-end", targetChat: "cli" });

    routeWSMessage(msg, handlers);

    expect(voiceHandler).toHaveBeenCalledWith({
      type: "voice:audio-end",
      targetChat: "cli",
    });
  });

  it("routes voice:speech-skip to voice handler", () => {
    const voiceHandler = vi.fn();
    const handlers = { voice: voiceHandler };
    const msg = JSON.stringify({ type: "voice:speech-skip", agentId: "test" });

    routeWSMessage(msg, handlers);

    expect(voiceHandler).toHaveBeenCalledWith({
      type: "voice:speech-skip",
      agentId: "test",
    });
  });

  it("ignores unknown message types", () => {
    const voiceHandler = vi.fn();
    const handlers = { voice: voiceHandler };
    const msg = JSON.stringify({ type: "unknown:event" });

    routeWSMessage(msg, handlers);

    expect(voiceHandler).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- --run ws-message-handler`
Expected: FAIL — module not found

- [ ] **Step 3: Create ws-message-router.ts**

Create `server/src/ws-message-router.ts`:

```typescript
export interface WSMessageHandlers {
  voice: (msg: Record<string, unknown>) => void;
}

export function routeWSMessage(
  raw: string | Buffer,
  handlers: WSMessageHandlers
): void {
  // Binary frames are handled separately (audio chunks)
  if (Buffer.isBuffer(raw)) return;

  try {
    const msg = JSON.parse(raw.toString());
    if (!msg?.type || typeof msg.type !== "string") return;

    if (msg.type.startsWith("voice:")) {
      handlers.voice(msg);
    }
  } catch {
    // Ignore malformed messages
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -w server -- --run ws-message-handler`
Expected: PASS

- [ ] **Step 5: Add message handler to ws.ts**

Modify `server/src/ws.ts` — inside the `wss.on("connection")` callback (after the session restore logic), add:

```typescript
import { routeWSMessage, type WSMessageHandlers } from "./ws-message-router.js";

// Inside setupWebSocket(), after wss.on("connection", (ws, req) => { ... session restore ... })
// Add a voiceEnabled flag per connection (toggled by client via voice:enable/voice:disable messages)
(ws as any).voiceEnabled = false;

ws.on("message", (data: Buffer | string) => {
  // Binary frames: audio PCM chunks — forward to voice manager
  if (Buffer.isBuffer(data)) {
    voiceMessageHandlers.onAudioChunk?.(ws, data);
    return;
  }

  // Handle voice enable/disable toggle from client
  try {
    const msg = JSON.parse(data.toString());
    if (msg.type === "voice:enable") {
      (ws as any).voiceEnabled = true;
      return;
    }
    if (msg.type === "voice:disable") {
      (ws as any).voiceEnabled = false;
      return;
    }
  } catch {}

  routeWSMessage(data, {
    voice: (msg) => voiceMessageHandlers.onVoiceMessage?.(ws, msg),
  });
});
```

Export a setter for handlers so voice-manager can register:

```typescript
export const voiceMessageHandlers: {
  onAudioChunk?: (ws: WebSocket, data: Buffer) => void;
  onVoiceMessage?: (ws: WebSocket, msg: Record<string, unknown>) => void;
} = {};
```

Also add a `broadcastBinary` function for sending audio frames to voice-enabled clients:

```typescript
export function broadcastBinary(data: Buffer, filter?: (ws: WebSocket) => boolean): void {
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      if (!filter || filter(client)) {
        client.send(data);
      }
    }
  }
}
```

- [ ] **Step 6: Build server to verify compilation**

Run: `npm run build -w shared && npm run build -w server`
Expected: Clean compilation

- [ ] **Step 7: Commit**

```bash
git add server/src/ws-message-router.ts server/src/ws.ts server/tests/ws-message-handler.test.ts
git commit -m "feat(server): add bidirectional WebSocket message handling"
```

---

### Task 3: Voice Synthesis (Claude Haiku verbal summary)

**Files:**
- Create: `server/src/voice-synthesis.ts`
- Create: `server/tests/voice-synthesis.test.ts`

- [ ] **Step 1: Write test for voice synthesis**

Create `server/tests/voice-synthesis.test.ts`:

```typescript
import { describe, it, expect, vi } from "vitest";
import {
  shouldSynthesize,
  buildVoicePrompt,
} from "../src/voice-synthesis.js";

describe("shouldSynthesize", () => {
  it("returns true for substantive responses over 50 chars", () => {
    expect(shouldSynthesize("This is a detailed explanation of the login flow and its variants.")).toBe(true);
  });

  it("returns false for short tool acknowledgments", () => {
    expect(shouldSynthesize("Reading file...")).toBe(false);
  });

  it("returns false for empty strings", () => {
    expect(shouldSynthesize("")).toBe(false);
  });

  it("returns false for code-only responses", () => {
    const codeBlock = "```typescript\nconst x = 1;\n```";
    expect(shouldSynthesize(codeBlock)).toBe(false);
  });
});

describe("buildVoicePrompt", () => {
  it("includes agent name and role", () => {
    const prompt = buildVoicePrompt(
      "test-agent",
      "code reviewer",
      "I found 3 issues in auth.ts: unused import on line 5, missing error handling on line 23, and a potential null pointer on line 45.",
      "detective"
    );
    expect(prompt).toContain("test-agent");
    expect(prompt).toContain("code reviewer");
    expect(prompt).toContain("detective");
  });

  it("includes the original response text", () => {
    const prompt = buildVoicePrompt("agent", "dev", "Found a bug in login", "builder");
    expect(prompt).toContain("Found a bug in login");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- --run voice-synthesis`
Expected: FAIL — module not found

- [ ] **Step 3: Implement voice-synthesis.ts**

Create `server/src/voice-synthesis.ts`:

```typescript
import Anthropic from "@anthropic-ai/sdk";

const anthropic = new Anthropic();

/**
 * Determines if a response warrants voice synthesis.
 * Tool calls, short acknowledgments, and code-only blocks are skipped.
 */
export function shouldSynthesize(text: string): boolean {
  if (!text || text.trim().length < 50) return false;

  // Skip if it's purely code blocks
  const withoutCodeBlocks = text.replace(/```[\s\S]*?```/g, "").trim();
  if (withoutCodeBlocks.length < 30) return false;

  return true;
}

/**
 * Builds the prompt for Claude to generate a verbal summary.
 */
export function buildVoicePrompt(
  agentName: string,
  role: string,
  originalResponse: string,
  archetype: string
): string {
  return `You are ${agentName}, a ${role} in a software development team.
Your team lead just asked you something or you just completed a task.
Rewrite the following response as you would SAY IT VERBALLY to your team lead.

Rules:
- Speak in Spanish (the team's language)
- No code, no variable names, no file paths, no imports
- Explain concepts, decisions, and results — not implementation details
- Be concise: 2-5 sentences for simple updates, up to 30 seconds of speech for explanations
- Match your personality archetype: ${archetype}
- If the response is an explanation the user asked for, give the full verbal explanation (up to 1 minute)
- If the response is a status update, keep it to 1-2 sentences
- If you need approval, state what you want to do clearly and ask

Technical response to rewrite:
${originalResponse}`;
}

/**
 * Calls Claude Haiku to produce a verbal version of a technical response.
 * Returns the verbal text, or null if synthesis fails.
 */
export async function synthesizeVerbal(
  agentName: string,
  role: string,
  originalResponse: string,
  archetype: string
): Promise<string | null> {
  // Short, code-free responses can be used as-is
  if (!shouldSynthesize(originalResponse)) return null;

  // If the response is already short and has no code, use it directly
  const withoutCode = originalResponse.replace(/```[\s\S]*?```/g, "").trim();
  if (withoutCode.length < 200 && !withoutCode.includes("import ") && !withoutCode.includes("const ")) {
    return withoutCode;
  }

  try {
    const response = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 300,
      messages: [
        {
          role: "user",
          content: buildVoicePrompt(agentName, role, originalResponse, archetype),
        },
      ],
    });

    const block = response.content[0];
    if (block.type === "text") {
      return block.text;
    }
    return null;
  } catch (err) {
    console.error("[voice-synthesis] Failed to synthesize verbal:", err);
    return null;
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run voice-synthesis`
Expected: PASS (only `shouldSynthesize` and `buildVoicePrompt` are tested — `synthesizeVerbal` calls external API)

- [ ] **Step 5: Commit**

```bash
git add server/src/voice-synthesis.ts server/tests/voice-synthesis.test.ts
git commit -m "feat(server): add voice synthesis module (Claude Haiku verbal summaries)"
```

---

### Task 4: Chatterbox TTS Client

**Files:**
- Create: `server/src/tts-client.ts`
- Create: `docker-compose.voice.yml`

- [ ] **Step 1: Create TTS client**

Create `server/src/tts-client.ts`:

```typescript
const TTS_BASE_URL = process.env.TTS_URL || "http://localhost:4123";

export interface TTSOptions {
  voice: string;
  exaggeration?: number;
  speed?: number;
}

/**
 * Checks if the Chatterbox TTS sidecar is available.
 */
export async function isTTSAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${TTS_BASE_URL}/voices`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Lists available voices from the Chatterbox API.
 */
export async function listVoices(): Promise<string[]> {
  const res = await fetch(`${TTS_BASE_URL}/voices`);
  if (!res.ok) throw new Error(`TTS voices failed: ${res.status}`);
  const data = (await res.json()) as { voices?: string[] };
  return data.voices ?? [];
}

/**
 * Registers a voice from a reference audio file.
 */
export async function registerVoice(name: string, audioPath: string): Promise<void> {
  const fs = await import("node:fs");
  const audioBuffer = fs.readFileSync(audioPath);
  const blob = new Blob([audioBuffer], { type: "audio/wav" });

  const form = new FormData();
  form.append("name", name);
  form.append("audio", blob, `${name}.wav`);

  const res = await fetch(`${TTS_BASE_URL}/voices`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) throw new Error(`Register voice failed: ${res.status}`);
}

/**
 * Converts text to speech audio using Chatterbox TTS.
 * Returns audio as a Buffer (Opus/OGG format).
 */
export async function textToSpeech(
  text: string,
  options: TTSOptions
): Promise<Buffer> {
  const res = await fetch(`${TTS_BASE_URL}/v1/audio/speech`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      input: text,
      voice: options.voice,
      response_format: "opus",
      speed: options.speed ?? 1.0,
      exaggeration: options.exaggeration ?? 0.5,
    }),
  });

  if (!res.ok) {
    throw new Error(`TTS failed: ${res.status} ${await res.text()}`);
  }

  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}
```

- [ ] **Step 2: Create Docker Compose for Chatterbox sidecar**

Create `docker-compose.voice.yml`:

```yaml
services:
  chatterbox:
    image: travisvn/chatterbox-tts-api:latest
    ports:
      - "4123:8000"
    volumes:
      - ./server/voices:/app/voices
    environment:
      - MODEL_TYPE=multilingual
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: 1
              capabilities: [gpu]
    # For Apple Silicon / CPU fallback, remove the deploy section above
    # and set: DEVICE=cpu or DEVICE=mps
    restart: unless-stopped
```

- [ ] **Step 3: Create server/voices directory with README**

```bash
mkdir -p server/voices
```

Create `server/voices/README.md`:

```markdown
# Agent Voice References

Place ~10-second WAV audio clips here, one per agent archetype.
Filename must match the archetype: `detective.wav`, `builder.wav`, etc.

These are used by Chatterbox TTS for zero-shot voice cloning.
Each agent will speak with a distinct voice based on their personality.

## Required files:
- detective.wav — measured, calm voice
- builder.wav — energetic, confident voice
- runner.wav — quick, direct voice
- sentinel.wav — serious, alert voice
- scholar.wav — thoughtful, deliberate voice
- mechanic.wav — practical, matter-of-fact voice
- operative.wav — crisp, efficient voice
```

- [ ] **Step 4: Commit**

```bash
git add server/src/tts-client.ts docker-compose.voice.yml server/voices/README.md
git commit -m "feat(server): add Chatterbox TTS client and Docker sidecar config"
```

---

### Task 5: Voice Manager (orchestration)

**Files:**
- Create: `server/src/voice-manager.ts`
- Create: `server/tests/voice-manager.test.ts`

- [ ] **Step 1: Write test for VoiceManager**

Create `server/tests/voice-manager.test.ts`:

```typescript
import { describe, it, expect, vi } from "vitest";
import {
  classifyPriority,
  isVoiceEnabledForChat,
} from "../src/voice-manager.js";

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- --run voice-manager`
Expected: FAIL

- [ ] **Step 3: Implement voice-manager.ts**

Create `server/src/voice-manager.ts`:

```typescript
import type { VoiceConfig, VoiceSpeechMeta } from "@oficina/shared";
import { DEFAULT_VOICE_CONFIG } from "@oficina/shared";
import { synthesizeVerbal, shouldSynthesize } from "./voice-synthesis.js";
import { textToSpeech, isTTSAvailable } from "./tts-client.js";
import { broadcast, broadcastBinary, voiceMessageHandlers } from "./ws.js";

let voiceConfig: VoiceConfig = { ...DEFAULT_VOICE_CONFIG };
let ttsAvailable = false;

/**
 * Initialize voice manager — check TTS availability and register WS handlers.
 */
export async function initVoiceManager(): Promise<void> {
  ttsAvailable = await isTTSAvailable();
  if (ttsAvailable) {
    console.log("[voice] Chatterbox TTS sidecar detected on :4123");
  } else {
    console.log("[voice] Chatterbox TTS not available — voice output disabled");
  }

  // Register WS message handlers
  voiceMessageHandlers.onVoiceMessage = handleVoiceMessage;
  voiceMessageHandlers.onAudioChunk = handleAudioChunk;
}

/**
 * Classify the priority of a voice message based on content.
 */
export function classifyPriority(
  text: string
): "approval" | "error" | "completion" | "explanation" {
  const lower = text.toLowerCase();
  if (
    lower.includes("permiso") ||
    lower.includes("aprobación") ||
    lower.includes("te parece") ||
    lower.includes("permission") ||
    lower.includes("approve")
  ) {
    return "approval";
  }
  if (
    lower.includes("error") ||
    lower.includes("falló") ||
    lower.includes("failed") ||
    lower.includes("crash")
  ) {
    return "error";
  }
  if (
    lower.includes("done") ||
    lower.includes("listo") ||
    lower.includes("terminé") ||
    lower.includes("complete") ||
    lower.includes("passing")
  ) {
    return "completion";
  }
  return "explanation";
}

/**
 * Check if voice is enabled for a specific chat.
 */
export function isVoiceEnabledForChat(
  config: VoiceConfig,
  chatId: string
): boolean {
  if (chatId in config.perChat) {
    return config.perChat[chatId];
  }
  return config.globalEnabled;
}

export function getVoiceConfig(): VoiceConfig {
  return { ...voiceConfig };
}

export function updateVoiceConfig(update: Partial<VoiceConfig>): void {
  voiceConfig = { ...voiceConfig, ...update };
  broadcast({ type: "voice:config-changed", config: voiceConfig } as any);
}

/**
 * Process an agent/CLI response for voice output.
 * Called from agent-process.ts and cli.ts after substantive responses.
 */
export async function processForVoice(params: {
  agentId: string;
  chatId: string;
  agentName: string;
  role: string;
  archetype: string;
  responseText: string;
  voiceName: string;
}): Promise<void> {
  if (!isVoiceEnabledForChat(voiceConfig, params.chatId)) return;
  if (!shouldSynthesize(params.responseText)) return;

  // Step 1: Generate verbal summary via Claude Haiku
  const verbalText = await synthesizeVerbal(
    params.agentName,
    params.role,
    params.responseText,
    params.archetype
  );
  if (!verbalText) return;

  const priority = classifyPriority(verbalText);

  // Step 2: Convert to speech if TTS is available
  if (ttsAvailable) {
    try {
      const audioBuffer = await textToSpeech(verbalText, {
        voice: params.voiceName,
        speed: voiceConfig.speed,
      });

      // Unique correlation ID to pair metadata + binary frames
      const speechId = `${params.agentId}-${Date.now()}`;

      // Send metadata frame first (only to voice-enabled clients)
      const meta: VoiceSpeechMeta = {
        type: "voice:speech-meta",
        speechId,
        agentId: params.agentId,
        chatId: params.chatId,
        text: verbalText,
        duration: estimateDuration(verbalText),
        priority,
      };
      broadcast(meta as any);

      // Then send binary audio frame (only to voice-enabled clients)
      broadcastBinary(audioBuffer, (ws) => (ws as any).voiceEnabled === true);
    } catch (err) {
      console.error("[voice] TTS failed:", err);
      // Still send subtitle-only event
      broadcast({
        type: "voice:speech-meta",
        agentId: params.agentId,
        chatId: params.chatId,
        text: verbalText,
        duration: 0,
        priority,
      } as any);
    }
  } else {
    // No TTS — send subtitle-only
    broadcast({
      type: "voice:speech-meta",
      agentId: params.agentId,
      chatId: params.chatId,
      text: verbalText,
      duration: 0,
      priority,
    } as any);
  }
}

function estimateDuration(text: string): number {
  // ~150 words per minute in Spanish
  const words = text.split(/\s+/).length;
  return Math.ceil((words / 150) * 60);
}

// STT audio buffer per WebSocket connection
const audioBuffers = new WeakMap<object, Buffer[]>();

function handleAudioChunk(ws: object, data: Buffer): void {
  if (!audioBuffers.has(ws)) {
    audioBuffers.set(ws, []);
  }
  audioBuffers.get(ws)!.push(data);
}

function handleVoiceMessage(ws: object, msg: Record<string, unknown>): void {
  if (msg.type === "voice:audio-end") {
    // Will be implemented in Phase 2 (STT)
    const chunks = audioBuffers.get(ws) || [];
    audioBuffers.delete(ws);
    // TODO: Phase 2 — send to Whisper for transcription
    console.log(`[voice] Received ${chunks.length} audio chunks for STT (not yet implemented)`);
  } else if (msg.type === "voice:speech-skip") {
    // Forward skip to all clients
    broadcast(msg as any);
  } else if (msg.type === "voice:config-update") {
    updateVoiceConfig(msg.config as Partial<VoiceConfig>);
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run voice-manager`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/voice-manager.ts server/tests/voice-manager.test.ts
git commit -m "feat(server): add VoiceManager orchestration module"
```

---

### Task 6: Hook Voice into Agent + CLI Response Pipeline

**Files:**
- Modify: `server/src/agent-process.ts:776-791`
- Modify: `server/src/cli.ts:504-511`
- Modify: `server/src/index.ts:59-69`

- [ ] **Step 1: Import and initialize VoiceManager in index.ts**

In `server/src/index.ts`, after the server listen call:

```typescript
import { initVoiceManager } from "./voice-manager.js";

// After server.listen callback:
initVoiceManager().catch((err) =>
  console.error("[voice] Init failed:", err)
);
```

- [ ] **Step 2: Hook voice into agent-process.ts**

In `server/src/agent-process.ts`, find the sprite phrase extraction area (around lines 776-791) where assistant text is finalized. After the sprite phrase broadcast, add:

```typescript
import { processForVoice } from "./voice-manager.js";

// After broadcastAgent(agentId, { type: "agent-tab:sprite_phrase", ... })
// Fire-and-forget voice processing (non-blocking)
processForVoice({
  agentId,
  chatId: agentId,
  agentName: agentMeta.name || agentId,
  role: agentMeta.role || "developer",
  archetype: personality?.archetype || "builder",
  responseText: fullResponseText,
  voiceName: personality?.archetype || "builder",
}).catch((err) => console.error("[voice] Agent voice failed:", err));
```

The exact insertion point: after the agent's full response text is assembled and the sprite phrase has been broadcast. Look for where `fullText` or accumulated assistant text is complete (the `result` event or end-of-stream).

- [ ] **Step 3: Hook voice into cli.ts**

In `server/src/cli.ts`, find the area where CLI responses are finalized (around the `cli:result` broadcast, ~line 725). Add:

```typescript
import { processForVoice } from "./voice-manager.js";

// After cliBroadcast({ type: "cli:result", ... })
processForVoice({
  agentId: "cli-director",
  chatId: "cli",
  agentName: "Johnny",
  role: "Director de la oficina",
  archetype: "operative",
  responseText: fullResponseText,
  voiceName: "operative",
}).catch((err) => console.error("[voice] CLI voice failed:", err));
```

- [ ] **Step 4: Build and verify**

Run: `npm run build -w shared && npm run build -w server`
Expected: Clean compilation

- [ ] **Step 5: Commit**

```bash
git add server/src/agent-process.ts server/src/cli.ts server/src/index.ts
git commit -m "feat(server): hook voice synthesis into agent and CLI response pipeline"
```

---

### Task 7: Client Voice Store + Config

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add voice state to Zustand store**

In `client/src/store.ts`, add to the `OfficeStore` interface (around line 237):

```typescript
// Voice
voiceConfig: import("@oficina/shared").VoiceConfig;
voiceQueue: Array<{
  agentId: string;
  chatId: string;
  text: string;
  audio: ArrayBuffer | null;
  duration: number;
  priority: "approval" | "error" | "completion" | "explanation";
}>;
voiceSpeaking: string | null; // agentId currently speaking
setVoiceConfig: (update: Partial<import("@oficina/shared").VoiceConfig>) => void;
toggleVoiceForChat: (chatId: string) => void;
enqueueVoice: (item: OfficeStore["voiceQueue"][0]) => void;
dequeueVoice: () => void;
setVoiceSpeaking: (agentId: string | null) => void;
```

Add implementations in the store creation (around line 600):

```typescript
voiceConfig: { globalEnabled: false, perChat: {}, volume: 0.8, speed: 1.0, pushToTalkKey: "Ctrl+Space" },
voiceQueue: [],
voiceSpeaking: null,

setVoiceConfig: (update) => set((s) => ({
  voiceConfig: { ...s.voiceConfig, ...update },
})),

toggleVoiceForChat: (chatId) => set((s) => {
  const current = s.voiceConfig.perChat[chatId];
  const globalDefault = s.voiceConfig.globalEnabled;
  const newValue = current !== undefined ? !current : !globalDefault;
  return {
    voiceConfig: {
      ...s.voiceConfig,
      perChat: { ...s.voiceConfig.perChat, [chatId]: newValue },
    },
  };
}),

enqueueVoice: (item) => set((s) => {
  const queue = [...s.voiceQueue, item];
  // Max 3 items, keep highest priority
  if (queue.length > 3) {
    const priorityOrder = ["approval", "error", "completion", "explanation"];
    queue.sort((a, b) => priorityOrder.indexOf(a.priority) - priorityOrder.indexOf(b.priority));
    queue.length = 3;
  }
  return { voiceQueue: queue };
}),

dequeueVoice: () => set((s) => ({
  voiceQueue: s.voiceQueue.slice(1),
})),

setVoiceSpeaking: (agentId) => set({ voiceSpeaking: agentId }),
```

Add `voiceConfig` to the `partialize` in persist middleware (around line 669):

```typescript
partialize: (state) => ({
  // existing...
  voiceConfig: state.voiceConfig,
}),
```

- [ ] **Step 2: Build client to verify**

Run: `npm run build -w shared && cd client && npx tsc --noEmit`
Expected: No type errors

- [ ] **Step 3: Commit**

```bash
git add client/src/store.ts
git commit -m "feat(client): add voice state and queue management to Zustand store"
```

---

### Task 8: Client WebSocket Voice Event Handling

**Files:**
- Modify: `client/src/ws-client.ts:24,506`

- [ ] **Step 1: Fix WS URL for remote access**

In `client/src/ws-client.ts`, replace the hardcoded URL construction (line 24):

```typescript
// Before:
const url = `ws://localhost:${SERVER_PORT}/ws${params}`;

// After:
const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
const wsHost = isLocal ? `localhost:${SERVER_PORT}` : window.location.host;
const url = `${wsProtocol}//${wsHost}/ws${params}`;
```

- [ ] **Step 2: Add voice event handlers**

In `client/src/ws-client.ts`, add binary message handling. The current WS `onmessage` handler assumes all messages are JSON text. Add binary detection at the top of the handler:

```typescript
ws.onmessage = (event) => {
  // Handle binary audio frames
  if (event.data instanceof Blob || event.data instanceof ArrayBuffer) {
    const audioData = event.data instanceof Blob
      ? event.data.arrayBuffer().then((buf) => handleAudioFrame(buf))
      : handleAudioFrame(event.data);
    return;
  }

  // Existing JSON handling...
  const data = JSON.parse(event.data) as WSEvent;
  // ...
};
```

Add voice event cases in the existing switch statement:

```typescript
case "voice:speech-meta": {
  const { speechId, agentId, chatId, text, duration, priority } = data as any;
  // Store metadata keyed by speechId — next binary frame pairs with it
  pendingVoiceMetas.set(speechId, { agentId, chatId, text, duration, priority });
  // Expect binary audio within 5s, otherwise treat as subtitle-only
  setTimeout(() => {
    if (pendingVoiceMetas.has(speechId)) {
      const meta = pendingVoiceMetas.get(speechId)!;
      pendingVoiceMetas.delete(speechId);
      store.enqueueVoice({ ...meta, audio: null, priority: meta.priority as any });
    }
  }, 5000);
  break;
}

case "voice:config-changed": {
  const { config } = data as any;
  store.setVoiceConfig(config);
  break;
}
```

Add the audio frame handler and pairing logic:

```typescript
// Map of speechId → metadata for pairing with binary audio frames
const pendingVoiceMetas = new Map<string, {
  agentId: string;
  chatId: string;
  text: string;
  duration: number;
  priority: string;
}>();

function handleAudioFrame(buffer: ArrayBuffer): void {
  // Pair with the oldest pending metadata (FIFO order)
  const firstKey = pendingVoiceMetas.keys().next().value;
  if (!firstKey) {
    // No metadata — discard orphan audio frame
    return;
  }
  const meta = pendingVoiceMetas.get(firstKey)!;
  pendingVoiceMetas.delete(firstKey);

  store.enqueueVoice({
    agentId: meta.agentId,
    chatId: meta.chatId,
    text: meta.text,
    audio: buffer,
    duration: meta.duration,
    priority: meta.priority as any,
  });
}
```

- [ ] **Step 3: Add binary send capability for PTT**

Add a function to send binary audio data through the WebSocket:

```typescript
export function sendAudioChunk(data: ArrayBuffer): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(data);
  }
}

export function sendVoiceEnd(targetChat: string): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "voice:audio-end", targetChat }));
  }
}

export function sendVoiceSkip(agentId: string): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "voice:speech-skip", agentId }));
  }
}

export function sendVoiceConfigUpdate(config: Partial<VoiceConfig>): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "voice:config-update", config }));
  }
}

export function sendVoiceEnable(enabled: boolean): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: enabled ? "voice:enable" : "voice:disable" }));
  }
}
```

- [ ] **Step 4: Verify client compiles**

Run: `cd client && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add client/src/ws-client.ts
git commit -m "feat(client): add voice events, binary audio, and dynamic WS URL"
```

---

### Task 9: Audio Playback Queue Component

**Files:**
- Create: `client/src/audio/audio-queue.ts`
- Create: `client/src/components/AudioPlayer.tsx`
- Create: `client/src/components/SubtitleOverlay.tsx`

- [ ] **Step 1: Create audio-queue.ts**

```typescript
// client/src/audio/audio-queue.ts

let audioContext: AudioContext | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let onPlaybackEnd: (() => void) | null = null;

function getAudioContext(): AudioContext {
  if (!audioContext) {
    audioContext = new AudioContext();
  }
  return audioContext;
}

export async function playAudio(
  buffer: ArrayBuffer,
  volume: number,
  speed: number,
  onEnd: () => void
): Promise<void> {
  const ctx = getAudioContext();
  if (ctx.state === "suspended") await ctx.resume();

  const audioBuffer = await ctx.decodeAudioData(buffer.slice(0));
  const source = ctx.createBufferSource();
  const gainNode = ctx.createGain();

  source.buffer = audioBuffer;
  source.playbackRate.value = speed;
  gainNode.gain.value = volume;

  source.connect(gainNode);
  gainNode.connect(ctx.destination);

  currentSource = source;
  onPlaybackEnd = onEnd;

  source.onended = () => {
    currentSource = null;
    onEnd();
  };

  source.start(0);
}

export function stopCurrentPlayback(): void {
  if (currentSource) {
    currentSource.stop();
    currentSource = null;
    onPlaybackEnd?.();
    onPlaybackEnd = null;
  }
}

export function isPlaying(): boolean {
  return currentSource !== null;
}
```

- [ ] **Step 2: Create AudioPlayer.tsx**

```tsx
// client/src/components/AudioPlayer.tsx
import { useEffect, useRef } from "react";
import { useOfficeStore } from "../store";
import { playAudio, stopCurrentPlayback } from "../audio/audio-queue";
import { sendVoiceSkip } from "../ws-client";

export function AudioPlayer() {
  const queue = useOfficeStore((s) => s.voiceQueue);
  const config = useOfficeStore((s) => s.voiceConfig);
  const speaking = useOfficeStore((s) => s.voiceSpeaking);
  const dequeue = useOfficeStore((s) => s.dequeueVoice);
  const setSpeaking = useOfficeStore((s) => s.setVoiceSpeaking);
  const isProcessing = useRef(false);

  useEffect(() => {
    if (isProcessing.current || queue.length === 0) return;
    const item = queue[0];
    if (!item.audio) {
      // Subtitle-only — show for estimated duration then dequeue
      setSpeaking(item.agentId);
      const timer = setTimeout(() => {
        setSpeaking(null);
        dequeue();
      }, Math.max(item.duration * 1000, 3000));
      return () => clearTimeout(timer);
    }

    isProcessing.current = true;
    setSpeaking(item.agentId);

    playAudio(item.audio, config.volume, config.speed, () => {
      isProcessing.current = false;
      setSpeaking(null);
      dequeue();
    }).catch(() => {
      isProcessing.current = false;
      setSpeaking(null);
      dequeue();
    });
  }, [queue, config.volume, config.speed, dequeue, setSpeaking]);

  if (!speaking || queue.length === 0) return null;

  const current = queue[0];

  return (
    <div className="audio-player-subtitle">
      <div className="subtitle-bar">
        <span className="subtitle-agent">{current.agentId}</span>
        <span className="subtitle-text">{current.text}</span>
        <button
          className="subtitle-skip"
          onClick={() => {
            stopCurrentPlayback();
            sendVoiceSkip(current.agentId);
          }}
          title="Saltar"
        >
          ⏭
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Create SubtitleOverlay.tsx**

```tsx
// client/src/components/SubtitleOverlay.tsx
import { useOfficeStore } from "../store";

export function SubtitleOverlay() {
  const speaking = useOfficeStore((s) => s.voiceSpeaking);
  const queue = useOfficeStore((s) => s.voiceQueue);

  if (!speaking || queue.length === 0) return null;
  const current = queue[0];

  return (
    <div style={{
      position: "fixed",
      bottom: 80,
      left: "50%",
      transform: "translateX(-50%)",
      background: "rgba(0,0,0,0.85)",
      color: "#fff",
      padding: "8px 16px",
      borderRadius: 8,
      maxWidth: "80%",
      fontSize: 14,
      textAlign: "center",
      zIndex: 9999,
      pointerEvents: "none",
    }}>
      <strong>{current.agentId}:</strong> {current.text}
    </div>
  );
}
```

- [ ] **Step 4: Verify client compiles**

Run: `cd client && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add client/src/audio/audio-queue.ts client/src/components/AudioPlayer.tsx client/src/components/SubtitleOverlay.tsx
git commit -m "feat(client): add audio playback queue, player, and subtitle overlay"
```

---

### Task 10: Voice Toggle UI

**Files:**
- Create: `client/src/components/VoiceToggle.tsx`
- Modify: `client/src/components/Toolbar.tsx`
- Modify: `client/src/components/ChatPanel.tsx`
- Modify: `client/src/components/AgentTab.tsx`
- Modify: `client/src/App.tsx`

- [ ] **Step 1: Create VoiceToggle.tsx**

```tsx
// client/src/components/VoiceToggle.tsx
import { useOfficeStore } from "../store";
import { sendVoiceConfigUpdate } from "../ws-client";

export function VoiceToggleGlobal() {
  const config = useOfficeStore((s) => s.voiceConfig);
  const setConfig = useOfficeStore((s) => s.setVoiceConfig);
  const theme = useOfficeStore((s) => s.theme);
  const btnClass = theme === "pixelart" ? "rpg-btn-grey" : "dm-btn";

  const toggle = () => {
    const newEnabled = !config.globalEnabled;
    const update = { globalEnabled: newEnabled };
    setConfig(update);
    sendVoiceConfigUpdate(update);
    // Notify server to filter binary audio frames for this connection
    sendVoiceEnable(newEnabled);
  };

  return (
    <button className={btnClass} onClick={toggle} title={config.globalEnabled ? "Voz: ON" : "Voz: OFF"}>
      {config.globalEnabled ? "🔊" : "🔇"}
    </button>
  );
}

export function VoiceToggleChat({ chatId }: { chatId: string }) {
  const config = useOfficeStore((s) => s.voiceConfig);
  const toggleChat = useOfficeStore((s) => s.toggleVoiceForChat);

  const isEnabled = chatId in config.perChat
    ? config.perChat[chatId]
    : config.globalEnabled;

  return (
    <button
      onClick={() => toggleChat(chatId)}
      title={isEnabled ? "Silenciar este agente" : "Activar voz"}
      style={{ background: "none", border: "none", cursor: "pointer", fontSize: 16 }}
    >
      {isEnabled ? "🔊" : "🔇"}
    </button>
  );
}
```

- [ ] **Step 2: Add global toggle to Toolbar.tsx**

In `client/src/components/Toolbar.tsx`, import and add the VoiceToggleGlobal button before the theme toggle (around line 58):

```tsx
import { VoiceToggleGlobal } from "./VoiceToggle";

// In JSX, before the theme toggle button:
<VoiceToggleGlobal />
```

- [ ] **Step 3: Add per-chat toggle to ChatPanel.tsx**

In `client/src/components/ChatPanel.tsx`, import and add VoiceToggleChat in the header area (near the model selector):

```tsx
import { VoiceToggleChat } from "./VoiceToggle";

// In the header/toolbar area of the chat:
<VoiceToggleChat chatId="cli" />
```

- [ ] **Step 4: Add per-chat toggle to AgentTab.tsx**

In `client/src/components/AgentTab.tsx`, import and add VoiceToggleChat in the header:

```tsx
import { VoiceToggleChat } from "./VoiceToggle";

// In the header area:
<VoiceToggleChat chatId={agentProcessId} />
```

- [ ] **Step 5: Add AudioPlayer and SubtitleOverlay to App.tsx**

In `client/src/App.tsx`, add the global audio components:

```tsx
import { AudioPlayer } from "./components/AudioPlayer";
import { SubtitleOverlay } from "./components/SubtitleOverlay";

// Inside the main App render, at the end (before closing div):
<AudioPlayer />
<SubtitleOverlay />
```

- [ ] **Step 6: Verify client compiles and renders**

Run: `cd client && npx tsc --noEmit`
Then manually test: `npm run dev` — verify toggle buttons appear, no console errors.

- [ ] **Step 7: Commit**

```bash
git add client/src/components/VoiceToggle.tsx client/src/components/Toolbar.tsx client/src/components/ChatPanel.tsx client/src/components/AgentTab.tsx client/src/App.tsx
git commit -m "feat(client): add voice toggle UI (global + per-chat) and integrate audio player"
```

---

### Task 10b: Pixi.js Speech Bubble Indicator

**Files:**
- Modify: `client/src/pixi/AgentSpriteContainer.ts` (or equivalent AgentSprite module)

- [ ] **Step 1: Add voice-speaking reactive check**

In the agent sprite's update loop or tick, check if `voiceSpeaking` from the store matches this agent's ID. If so, show a pulsing speech bubble on the sprite:

```typescript
// Inside the agent sprite update/tick method:
import { useOfficeStore } from "../store";

// In the animation loop or update callback:
const speaking = useOfficeStore.getState().voiceSpeaking;
if (speaking === this.agentId && !this.speechBubbleActive) {
  this.showSpeechBubble("🔊", "alert"); // Use existing speech bubble system with pulsing mode
  this.speechBubbleActive = true;
} else if (speaking !== this.agentId && this.speechBubbleActive) {
  this.hideSpeechBubble();
  this.speechBubbleActive = false;
}
```

The exact integration depends on the existing `SpeechBubble` / `BubbleManager` API in the Pixi scene. Use the existing alert bubble mechanism (already used for `waiting_input` state) with the speaking agent's verbal text as content.

- [ ] **Step 2: Verify visually**

Run: `npm run dev`
When voice is enabled and an agent speaks, their sprite should show a pulsing speech bubble.

- [ ] **Step 3: Commit**

```bash
git add client/src/pixi/AgentSpriteContainer.ts
git commit -m "feat(pixi): show pulsing speech bubble on sprite when agent is speaking"
```

---

## Phase 2: STT — User Speaks

### Task 11: Whisper.cpp STT Handler

**Files:**
- Create: `server/src/stt-handler.ts`
- Modify: `server/package.json`

- [ ] **Step 1: Install whisper-node dependency**

Run: `cd server && npm install whisper-node`

Note: If `whisper-node` fails to build (native addon), fall back to a child process approach with the `whisper.cpp` binary. Document the fallback in a comment.

- [ ] **Step 2: Create stt-handler.ts**

```typescript
// server/src/stt-handler.ts
import { writeFileSync, unlinkSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

let whisper: any = null;
let sttAvailable = false;

/**
 * Initialize STT — try to load whisper-node.
 */
export async function initSTT(): Promise<boolean> {
  try {
    const whisperModule = await import("whisper-node");
    whisper = whisperModule.default || whisperModule;
    sttAvailable = true;
    console.log("[stt] Whisper.cpp loaded successfully");
    return true;
  } catch (err) {
    console.warn("[stt] whisper-node not available — STT disabled:", (err as Error).message);
    sttAvailable = false;
    return false;
  }
}

export function isSTTAvailable(): boolean {
  return sttAvailable;
}

/**
 * Transcribe audio from raw PCM Int16 chunks.
 * Writes to a temp WAV file, runs Whisper, returns text.
 */
export async function transcribe(
  pcmChunks: Buffer[]
): Promise<{ text: string; lang: string; confidence: number }> {
  if (!sttAvailable) {
    throw new Error("STT not initialized");
  }

  // Combine chunks into single PCM buffer
  const pcm = Buffer.concat(pcmChunks);

  // Write as WAV (16kHz, 16-bit, mono)
  const wavPath = join(tmpdir(), `oficina-stt-${Date.now()}.wav`);
  const wavHeader = createWavHeader(pcm.length, 16000, 1, 16);
  const wavBuffer = Buffer.concat([wavHeader, pcm]);
  writeFileSync(wavPath, wavBuffer);

  try {
    const result = await whisper.transcribe(wavPath, {
      modelName: "small",
      language: "auto",
    });

    const text = Array.isArray(result)
      ? result.map((r: any) => r.speech || r.text || "").join(" ").trim()
      : String(result);

    return {
      text,
      lang: "auto",
      confidence: 0.9,
    };
  } finally {
    // Clean up temp file
    if (existsSync(wavPath)) unlinkSync(wavPath);
  }
}

/**
 * Creates a WAV file header for raw PCM data.
 */
function createWavHeader(
  dataSize: number,
  sampleRate: number,
  channels: number,
  bitsPerSample: number
): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return header;
}
```

- [ ] **Step 3: Commit**

```bash
git add server/src/stt-handler.ts server/package.json server/package-lock.json
git commit -m "feat(server): add Whisper.cpp STT handler via whisper-node"
```

---

### Task 12: Wire STT into Voice Manager

**Files:**
- Modify: `server/src/voice-manager.ts`
- Modify: `server/src/index.ts`

- [ ] **Step 1: Update voice-manager to use STT**

In `server/src/voice-manager.ts`, replace the TODO placeholder in `handleVoiceMessage` for `voice:audio-end`:

```typescript
import { initSTT, transcribe, isSTTAvailable } from "./stt-handler.js";

// In initVoiceManager(), add:
await initSTT();

// Replace the TODO in handleVoiceMessage:
if (msg.type === "voice:audio-end") {
  const chunks = audioBuffers.get(ws) || [];
  audioBuffers.delete(ws);

  if (chunks.length === 0 || !isSTTAvailable()) return;

  const targetChat = (msg as any).targetChat || "cli";

  transcribe(chunks)
    .then((result) => {
      // Send transcription back to client
      broadcast({
        type: "voice:transcription",
        text: result.text,
        confidence: result.confidence,
        lang: result.lang,
      } as any);
    })
    .catch((err) => {
      console.error("[voice] STT failed:", err);
    });
}
```

- [ ] **Step 2: Build and verify**

Run: `npm run build -w shared && npm run build -w server`
Expected: Clean compilation

- [ ] **Step 3: Commit**

```bash
git add server/src/voice-manager.ts server/src/index.ts
git commit -m "feat(server): wire STT transcription into voice manager pipeline"
```

---

### Task 13: Push-to-Talk Component

**Files:**
- Create: `client/src/audio/audio-capture.worklet.ts`
- Create: `client/src/components/PushToTalk.tsx`
- Modify: `client/src/App.tsx`

- [ ] **Step 1: Create AudioWorklet processor**

**Important:** AudioWorklet files must be plain JS served as static assets. Vite cannot process `.ts` worklet files via `import.meta.url`. Place this in `client/public/` so it's served as-is.

Create `client/public/audio-capture-worklet.js`:

```javascript
// This file runs in the AudioWorklet thread — must be plain JS in public/
class AudioCaptureProcessor extends AudioWorkletProcessor {
  process(inputs: Float32Array[][], _outputs: Float32Array[][], _params: Record<string, Float32Array>): boolean {
    const input = inputs[0];
    if (input && input[0]) {
      // Convert Float32 to Int16
      const float32 = input[0];
      const int16 = new Int16Array(float32.length);
      for (let i = 0; i < float32.length; i++) {
        const s = Math.max(-1, Math.min(1, float32[i]));
        int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage(int16.buffer, [int16.buffer]);
    }
    return true;
  }
}

registerProcessor("audio-capture-processor", AudioCaptureProcessor);
```

- [ ] **Step 2: Create PushToTalk.tsx**

```tsx
// client/src/components/PushToTalk.tsx
import { useCallback, useEffect, useRef, useState } from "react";
import { useOfficeStore } from "../store";
import { sendAudioChunk, sendVoiceEnd } from "../ws-client";

export function PushToTalk() {
  const config = useOfficeStore((s) => s.voiceConfig);
  const activeTab = useOfficeStore((s) => s.activeTab);
  const [recording, setRecording] = useState(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true },
      });
      streamRef.current = stream;

      const ctx = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = ctx;

      // Load worklet from public/ (plain JS, Vite serves as-is)
      await ctx.audioWorklet.addModule("/audio-capture-worklet.js");

      const source = ctx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(ctx, "audio-capture-processor");
      workletRef.current = worklet;

      worklet.port.onmessage = (e: MessageEvent) => {
        sendAudioChunk(e.data);
      };

      source.connect(worklet);
      setRecording(true);
    } catch (err) {
      console.error("[ptt] Failed to start recording:", err);
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (workletRef.current) {
      workletRef.current.disconnect();
      workletRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    // Determine target chat from active tab
    const targetChat = activeTab || "cli";
    sendVoiceEnd(targetChat);
    setRecording(false);
  }, [activeTab]);

  // Keyboard shortcut: Ctrl+Space
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.code === "Space" && !recording) {
        e.preventDefault();
        startRecording();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && recording) {
        e.preventDefault();
        stopRecording();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [recording, startRecording, stopRecording]);

  if (!config.globalEnabled) return null;

  return (
    <button
      className="ptt-button"
      onMouseDown={startRecording}
      onMouseUp={stopRecording}
      onTouchStart={startRecording}
      onTouchEnd={stopRecording}
      style={{
        position: "fixed",
        bottom: 24,
        right: 24,
        width: 56,
        height: 56,
        borderRadius: "50%",
        background: recording ? "#ef4444" : "var(--color-accent)",
        color: "#fff",
        border: "none",
        fontSize: 24,
        cursor: "pointer",
        zIndex: 9998,
        boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
        transition: "background 0.2s",
      }}
      title="Mantén presionado para hablar (Ctrl+Space)"
    >
      🎤
    </button>
  );
}
```

- [ ] **Step 3: Add PushToTalk to App.tsx**

```tsx
import { PushToTalk } from "./components/PushToTalk";

// At the end of App render, next to AudioPlayer/SubtitleOverlay:
<PushToTalk />
```

- [ ] **Step 4: Handle voice:transcription in ws-client.ts**

Add to the switch statement in `client/src/ws-client.ts`:

```typescript
case "voice:transcription": {
  const { text } = data as any;
  if (text && text.trim()) {
    // Determine API base URL dynamically (works locally and via tunnel)
    const apiBase = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
      ? `http://localhost:${SERVER_PORT}`
      : `${window.location.protocol}//${window.location.host}`;

    // Inject transcribed text as user message in active chat
    const activeTab = store.activeTab;
    if (activeTab && activeTab !== "cli") {
      // Agent tab — send to agent
      fetch(`${apiBase}/api/agents/${activeTab}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
    } else {
      // CLI — send to main chat
      fetch(`${apiBase}/api/cli/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
    }
    // Local message is added via the server's response broadcast (cli:assistant / agent-tab:assistant)
    // which the existing WS handler already processes — no direct store mutation needed.
    // Optionally show a "transcribing..." indicator:
    store.appendChatMessage?.({ role: "user", content: text });
  }
  break;
}
```

- [ ] **Step 5: Verify**

Run: `cd client && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 6: Commit**

```bash
git add client/src/audio/audio-capture.worklet.ts client/src/components/PushToTalk.tsx client/src/App.tsx client/src/ws-client.ts
git commit -m "feat(client): add push-to-talk component with AudioWorklet capture"
```

---

## Phase 3: Remote Tunnel

### Task 14: Tunnel Manager

**Files:**
- Create: `server/src/tunnel-manager.ts`
- Create: `server/tests/tunnel-manager.test.ts`

- [ ] **Step 1: Write test for tunnel URL parsing**

Create `server/tests/tunnel-manager.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { parseTunnelUrl } from "../src/tunnel-manager.js";

describe("parseTunnelUrl", () => {
  it("parses trycloudflare.com URL from stdout", () => {
    const output = "2026-03-21T10:00:00Z INF |  https://some-random-name.trycloudflare.com";
    expect(parseTunnelUrl(output)).toBe("https://some-random-name.trycloudflare.com");
  });

  it("returns null for non-URL output", () => {
    expect(parseTunnelUrl("Starting tunnel...")).toBeNull();
  });

  it("parses custom domain URL", () => {
    const output = "INF | https://oficina.example.com registered";
    expect(parseTunnelUrl(output)).toBe("https://oficina.example.com");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- --run tunnel-manager`
Expected: FAIL

- [ ] **Step 3: Implement tunnel-manager.ts**

```typescript
// server/src/tunnel-manager.ts
import { spawn, type ChildProcess } from "node:child_process";
import { writeFileSync, readFileSync, unlinkSync, existsSync } from "node:fs";
import { broadcast } from "./ws.js";

const PID_FILE = "/tmp/oficina-tunnel.pid";
let tunnelProcess: ChildProcess | null = null;
let tunnelUrl: string | null = null;

/**
 * Parse tunnel URL from cloudflared stdout.
 */
export function parseTunnelUrl(output: string): string | null {
  const match = output.match(/https:\/\/[a-zA-Z0-9\-]+\.[a-zA-Z0-9.\-]+/);
  return match ? match[0] : null;
}

/**
 * Start a Cloudflare Tunnel.
 * Quick mode: random trycloudflare.com URL, no auth.
 * Named mode: uses existing tunnel config if available.
 */
export async function startTunnel(port: number): Promise<{ url: string }> {
  if (tunnelProcess) {
    throw new Error("Tunnel already running");
  }

  // Kill any stale tunnel from previous crash
  cleanupStaleTunnel();

  return new Promise((resolve, reject) => {
    const proc = spawn("cloudflared", ["tunnel", "--url", `http://localhost:${port}`], {
      stdio: ["ignore", "pipe", "pipe"],
    });

    tunnelProcess = proc;
    writeFileSync(PID_FILE, String(proc.pid));

    let resolved = false;
    const timeout = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        reject(new Error("Tunnel startup timed out (30s)"));
        stopTunnel();
      }
    }, 30000);

    const handleOutput = (data: Buffer) => {
      const line = data.toString();
      if (!resolved) {
        const url = parseTunnelUrl(line);
        if (url) {
          resolved = true;
          clearTimeout(timeout);
          tunnelUrl = url;
          broadcast({ type: "tunnel:started", url } as any);
          resolve({ url });
        }
      }
    };

    proc.stdout?.on("data", handleOutput);
    proc.stderr?.on("data", handleOutput);

    proc.on("error", (err) => {
      if (!resolved) {
        resolved = true;
        clearTimeout(timeout);
        reject(new Error(`cloudflared not found: ${err.message}. Install from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/`));
      }
    });

    proc.on("exit", (code) => {
      tunnelProcess = null;
      tunnelUrl = null;
      cleanupPidFile();
      if (!resolved) {
        resolved = true;
        clearTimeout(timeout);
        reject(new Error(`cloudflared exited with code ${code}`));
      } else {
        broadcast({ type: "tunnel:stopped" } as any);
      }
    });
  });
}

/**
 * Stop the running tunnel.
 */
export function stopTunnel(): void {
  if (tunnelProcess) {
    tunnelProcess.kill("SIGTERM");
    tunnelProcess = null;
    tunnelUrl = null;
    cleanupPidFile();
    broadcast({ type: "tunnel:stopped" } as any);
  }
}

export function getTunnelStatus(): { active: boolean; url: string | null } {
  return { active: tunnelProcess !== null, url: tunnelUrl };
}

function cleanupStaleTunnel(): void {
  if (existsSync(PID_FILE)) {
    try {
      const pid = parseInt(readFileSync(PID_FILE, "utf8"), 10);
      process.kill(pid, "SIGTERM");
    } catch {
      // Process already dead
    }
    cleanupPidFile();
  }
}

function cleanupPidFile(): void {
  try {
    if (existsSync(PID_FILE)) unlinkSync(PID_FILE);
  } catch {}
}

/**
 * Register shutdown handlers to clean up tunnel on exit.
 */
export function registerShutdownHandlers(): void {
  const cleanup = () => {
    stopTunnel();
    process.exit(0);
  };
  process.on("SIGTERM", cleanup);
  process.on("SIGINT", cleanup);
}
```

- [ ] **Step 4: Run tests**

Run: `npm test -w server -- --run tunnel-manager`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/tunnel-manager.ts server/tests/tunnel-manager.test.ts
git commit -m "feat(server): add Cloudflare Tunnel manager with PID tracking"
```

---

### Task 15: Tunnel REST Routes + QR Code

**Files:**
- Create: `server/src/voice-routes.ts`
- Modify: `server/src/index.ts`
- Modify: `server/package.json`

- [ ] **Step 1: Install qrcode dependency**

Run: `cd server && npm install qrcode && npm install -D @types/qrcode`

- [ ] **Step 2: Create voice-routes.ts**

```typescript
// server/src/voice-routes.ts
import { Router } from "express";
import { startTunnel, stopTunnel, getTunnelStatus } from "./tunnel-manager.js";
import { getVoiceConfig, updateVoiceConfig } from "./voice-manager.js";
import { isTTSAvailable } from "./tts-client.js";
import { isSTTAvailable } from "./stt-handler.js";
import QRCode from "qrcode";
import { SERVER_PORT } from "@oficina/shared";

export function createVoiceRoutes(): Router {
  const router = Router();

  // Voice config
  router.get("/api/voice/config", (_req, res) => {
    res.json(getVoiceConfig());
  });

  router.put("/api/voice/config", (req, res) => {
    updateVoiceConfig(req.body);
    res.json(getVoiceConfig());
  });

  router.get("/api/voice/status", async (_req, res) => {
    res.json({
      ttsAvailable: await isTTSAvailable(),
      sttAvailable: isSTTAvailable(),
    });
  });

  // Tunnel
  router.post("/api/tunnel/start", async (_req, res) => {
    try {
      const result = await startTunnel(SERVER_PORT);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/api/tunnel/stop", (_req, res) => {
    stopTunnel();
    res.json({ stopped: true });
  });

  router.get("/api/tunnel/status", (_req, res) => {
    res.json(getTunnelStatus());
  });

  router.get("/api/tunnel/qr", async (_req, res) => {
    const { url } = getTunnelStatus();
    if (!url) {
      res.status(404).json({ error: "No tunnel active" });
      return;
    }
    try {
      const png = await QRCode.toBuffer(url, { width: 256, margin: 2 });
      res.type("image/png").send(png);
    } catch (err) {
      res.status(500).json({ error: "QR generation failed" });
    }
  });

  return router;
}
```

- [ ] **Step 3: Register routes and shutdown handlers in index.ts**

In `server/src/index.ts`:

```typescript
import { createVoiceRoutes } from "./voice-routes.js";
import { registerShutdownHandlers } from "./tunnel-manager.js";

// After createRoutes():
app.use(createVoiceRoutes());

// After server.listen():
registerShutdownHandlers();
```

- [ ] **Step 4: Build and verify**

Run: `npm run build -w shared && npm run build -w server`
Expected: Clean compilation

- [ ] **Step 5: Commit**

```bash
git add server/src/voice-routes.ts server/src/index.ts server/package.json server/package-lock.json
git commit -m "feat(server): add tunnel and voice REST routes with QR code generation"
```

---

### Task 16: Tunnel Control UI

**Files:**
- Create: `client/src/components/TunnelControl.tsx`
- Modify: `client/src/components/Toolbar.tsx`

- [ ] **Step 1: Create TunnelControl.tsx**

```tsx
// client/src/components/TunnelControl.tsx
import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import { SERVER_PORT } from "@oficina/shared";

// Dynamic API base — works locally and through tunnel
function apiBase(): string {
  const h = window.location.hostname;
  return h === "localhost" || h === "127.0.0.1"
    ? `http://localhost:${SERVER_PORT}`
    : `${window.location.protocol}//${window.location.host}`;
}

export function TunnelControl() {
  const theme = useOfficeStore((s) => s.theme);
  const btnClass = theme === "pixelart" ? "rpg-btn-grey" : "dm-btn";
  const [active, setActive] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Check tunnel status on mount
  useEffect(() => {
    fetch(`${apiBase()}/api/tunnel/status`)
      .then((r) => r.json())
      .then((data) => {
        setActive(data.active);
        setUrl(data.url);
      })
      .catch(() => {});
  }, []);

  const toggle = async () => {
    setError(null);
    setLoading(true);
    try {
      if (active) {
        await fetch(`${apiBase()}/api/tunnel/stop`, { method: "POST" });
        setActive(false);
        setUrl(null);
      } else {
        const res = await fetch(`${apiBase()}/api/tunnel/start`, { method: "POST" });
        const data = await res.json();
        if (res.ok) {
          setActive(true);
          setUrl(data.url);
        } else {
          setError(data.error);
        }
      }
    } catch (err) {
      setError((err as Error).message);
    }
    setLoading(false);
  };

  return (
    <>
      <button
        className={btnClass}
        onClick={toggle}
        disabled={loading}
        title={active ? `Remote: ${url}` : "Activar acceso remoto"}
        style={{ position: "relative" }}
      >
        {loading ? "⏳" : active ? "📡" : "📡"}
        {active && <span style={{ position: "absolute", top: -2, right: -2, width: 6, height: 6, borderRadius: "50%", background: "#22c55e" }} />}
      </button>

      {active && url && (
        <button className={btnClass} onClick={() => setShowQr(!showQr)} title="Mostrar QR">
          QR
        </button>
      )}

      {showQr && url && (
        <div style={{
          position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
          background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center",
          justifyContent: "center", zIndex: 10000,
        }} onClick={() => setShowQr(false)}>
          <div style={{ background: "#fff", padding: 24, borderRadius: 12, textAlign: "center" }}
               onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 12px", color: "#000" }}>Escanear para conectar</h3>
            <img src={`${apiBase()}/api/tunnel/qr`} alt="QR Code" width={256} height={256} />
            <p style={{ margin: "12px 0 0", fontSize: 12, color: "#666", wordBreak: "break-all" }}>{url}</p>
            <button onClick={() => { navigator.clipboard.writeText(url); }} style={{
              marginTop: 8, padding: "6px 16px", cursor: "pointer",
            }}>Copiar URL</button>
          </div>
        </div>
      )}

      {error && (
        <span style={{ color: "var(--color-error)", fontSize: 11, marginLeft: 4 }}>{error}</span>
      )}
    </>
  );
}
```

- [ ] **Step 2: Add TunnelControl to Toolbar.tsx**

In `client/src/components/Toolbar.tsx`:

```tsx
import { TunnelControl } from "./TunnelControl";

// In JSX, next to VoiceToggleGlobal:
<TunnelControl />
```

- [ ] **Step 3: Verify**

Run: `cd client && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add client/src/components/TunnelControl.tsx client/src/components/Toolbar.tsx
git commit -m "feat(client): add tunnel control UI with QR code modal"
```

---

## Phase 4: Mobile-Responsive UI

### Task 17: Mobile Layout

**Files:**
- Create: `client/src/components/MobileLayout.tsx`
- Modify: `client/src/components/MainPanel.tsx`
- Modify: `client/src/styles/global.css`

- [ ] **Step 1: Create MobileLayout.tsx**

```tsx
// client/src/components/MobileLayout.tsx
import { useState } from "react";
import { useOfficeStore } from "../store";
import ChatPanel from "./ChatPanel";
import AgentTab from "./AgentTab";
import GitPanel from "./GitPanel";
import WorkflowPanel from "./WorkflowPanel";

type MobileTab = "chat" | "agents" | "git" | "workflows" | "office";

export function MobileLayout() {
  const [tab, setTab] = useState<MobileTab>("chat");
  const agents = useOfficeStore((s) => s.agents);
  const agentProcesses = useOfficeStore((s) => s.agentProcesses);
  const theme = useOfficeStore((s) => s.theme);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);

  const runningAgents = Object.entries(agentProcesses).filter(
    ([, p]) => p.status === "processing" || p.status === "waiting_input"
  );

  return (
    <div className="mobile-layout">
      <div className="mobile-content">
        {tab === "chat" && <ChatPanel />}

        {tab === "agents" && !selectedAgent && (
          <div className="mobile-agent-list">
            {runningAgents.length === 0 && (
              <p style={{ padding: 16, opacity: 0.6 }}>No hay agentes activos</p>
            )}
            {runningAgents.map(([id, proc]) => (
              <div key={id} className="mobile-agent-card" onClick={() => setSelectedAgent(id)}>
                <span className="agent-status-dot" data-status={proc.status} />
                <span>{proc.agentType || id}</span>
              </div>
            ))}
          </div>
        )}

        {tab === "agents" && selectedAgent && (
          <>
            <button onClick={() => setSelectedAgent(null)} className="mobile-back-btn">
              ← Agentes
            </button>
            <AgentTab agentProcessId={selectedAgent} />
          </>
        )}

        {tab === "git" && <GitPanel />}
        {tab === "workflows" && <WorkflowPanel />}

        {tab === "office" && (
          <div className="mobile-office-list">
            {Object.values(agents).map((agent) => (
              <div key={agent.id} className="mobile-agent-card">
                <span className="agent-status-dot" data-status={agent.state} />
                <div>
                  <strong>{agent.name}</strong>
                  <p style={{ fontSize: 12, opacity: 0.7, margin: 0 }}>{agent.role}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <nav className="mobile-tab-bar">
        {([
          ["chat", "💬", "Chat"],
          ["agents", "🤖", "Agentes"],
          ["git", "📊", "Git"],
          ["workflows", "🔀", "Workflows"],
          ["office", "🏢", "Oficina"],
        ] as [MobileTab, string, string][]).map(([key, icon, label]) => (
          <button
            key={key}
            className={`mobile-tab ${tab === key ? "active" : ""}`}
            onClick={() => { setTab(key); setSelectedAgent(null); }}
          >
            <span>{icon}</span>
            <span className="mobile-tab-label">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
```

- [ ] **Step 2: Add responsive detection in MainPanel.tsx**

At the top of `client/src/components/MainPanel.tsx`:

```tsx
import { MobileLayout } from "./MobileLayout";

// Inside the component, detect mobile:
const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

useEffect(() => {
  const handler = () => setIsMobile(window.innerWidth < 768);
  window.addEventListener("resize", handler);
  return () => window.removeEventListener("resize", handler);
}, []);

// Early return for mobile:
if (isMobile) return <MobileLayout />;
```

- [ ] **Step 3: Add mobile CSS to global.css**

Append to `client/src/styles/global.css`:

```css
/* Mobile Layout */
.mobile-layout {
  display: flex;
  flex-direction: column;
  height: 100vh;
}

.mobile-content {
  flex: 1;
  overflow-y: auto;
}

.mobile-tab-bar {
  display: flex;
  border-top: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  padding: 4px 0;
}

.mobile-tab {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 4px;
  background: none;
  border: none;
  color: var(--color-text-secondary);
  cursor: pointer;
  font-size: 10px;
}

.mobile-tab.active {
  color: var(--color-accent);
}

.mobile-tab span:first-child {
  font-size: 20px;
}

.mobile-agent-list,
.mobile-office-list {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mobile-agent-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  background: var(--color-bg-surface);
  border-radius: var(--radius-md);
  cursor: pointer;
}

.mobile-back-btn {
  padding: 8px 16px;
  background: none;
  border: none;
  color: var(--color-accent);
  cursor: pointer;
  font-size: 14px;
}

@media (min-width: 768px) {
  .mobile-layout { display: none; }
}
```

- [ ] **Step 4: Verify**

Run: `cd client && npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add client/src/components/MobileLayout.tsx client/src/components/MainPanel.tsx client/src/styles/global.css
git commit -m "feat(client): add mobile-responsive layout with bottom tab navigation"
```

---

## Phase 5: Role-Based Access

### Task 18: Role Auth Middleware

**Files:**
- Create: `server/src/role-auth.ts`
- Modify: `server/src/index.ts`
- Modify: `server/package.json`

- [ ] **Step 1: Install jsonwebtoken**

Run: `cd server && npm install jsonwebtoken && npm install -D @types/jsonwebtoken`

- [ ] **Step 2: Create role-auth.ts**

```typescript
// server/src/role-auth.ts
import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

export type Role = "controller" | "viewer";

interface RoleConfig {
  controllers: string[]; // email addresses with full access
}

let roleConfig: RoleConfig = { controllers: [] };

export function setRoleConfig(config: RoleConfig): void {
  roleConfig = config;
}

/**
 * Extracts user role from Cloudflare Access JWT or defaults to controller for local requests.
 */
export function getRoleFromRequest(req: Request): { email: string | null; role: Role } {
  // Local requests are always controller
  const host = req.hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    return { email: null, role: "controller" };
  }

  // Check Cloudflare Access JWT
  const cfJwt = req.headers["cf-access-jwt-assertion"] as string | undefined;
  if (!cfJwt) {
    // No JWT = quick tunnel mode, default to controller (no auth)
    return { email: null, role: "controller" };
  }

  try {
    const decoded = jwt.decode(cfJwt) as { email?: string } | null;
    const email = decoded?.email || null;

    if (email && roleConfig.controllers.includes(email)) {
      return { email, role: "controller" };
    }
    return { email, role: "viewer" };
  } catch {
    return { email: null, role: "viewer" };
  }
}

/**
 * Middleware that requires controller role for write operations.
 */
export function requireController(req: Request, res: Response, next: NextFunction): void {
  const { role } = getRoleFromRequest(req);
  if (role !== "controller") {
    res.status(403).json({ error: "Controller role required" });
    return;
  }
  next();
}

/**
 * Middleware that attaches role info to request.
 */
export function attachRole(req: Request, _res: Response, next: NextFunction): void {
  const roleInfo = getRoleFromRequest(req);
  (req as any).userRole = roleInfo.role;
  (req as any).userEmail = roleInfo.email;
  next();
}
```

- [ ] **Step 3: Apply middleware to write routes in index.ts**

In `server/src/index.ts`:

```typescript
import { attachRole, requireController } from "./role-auth.js";

// Apply role detection globally:
app.use(attachRole);

// Protect write endpoints (add before route registration):
app.post("/api/cli/send", requireController);
app.post("/api/agents/launch", requireController);
app.post("/api/agents/:id/send", requireController);
app.post("/api/git/commit", requireController);
app.post("/api/workflows/run", requireController);
app.post("/api/permit", requireController);
app.post("/api/permit-all", requireController);
```

- [ ] **Step 4: Add role endpoint**

In `server/src/voice-routes.ts`:

```typescript
import { getRoleFromRequest } from "./middleware/role-auth.js";

router.get("/api/auth/role", (req, res) => {
  res.json(getRoleFromRequest(req));
});
```

- [ ] **Step 5: Build and verify**

Run: `npm run build -w shared && npm run build -w server`
Expected: Clean compilation

- [ ] **Step 6: Commit**

```bash
git add server/src/role-auth.ts server/src/index.ts server/src/voice-routes.ts server/package.json server/package-lock.json
git commit -m "feat(server): add role-based access control middleware for remote access"
```

---

## Final Integration

### Task 19: End-to-End Verification

- [ ] **Step 1: Start Chatterbox sidecar (if GPU available)**

Run: `docker compose -f docker-compose.voice.yml up -d`
If no GPU: skip — TTS will be disabled, voice works in subtitle-only mode.

- [ ] **Step 2: Start the app**

Run: `npm run dev`
Expected: Server starts on :4800, client on :5173, voice manager initializes.

- [ ] **Step 3: Test voice toggle**

1. Open app in browser
2. Click 🔊 in toolbar → global voice ON
3. Verify per-chat toggle appears in ChatPanel header
4. Send a message to CLI → verify subtitle appears (if no TTS) or audio plays (if TTS running)

- [ ] **Step 4: Test push-to-talk**

1. Hold Ctrl+Space → red mic button should appear / recording indicator
2. Speak a short phrase in Spanish
3. Release → verify transcription appears in chat (if Whisper available)

- [ ] **Step 5: Test tunnel**

1. Click 📡 in toolbar → tunnel starts
2. Verify URL appears and QR button shows
3. Scan QR from phone → verify mobile layout loads
4. Send command from phone → verify it reaches the agent

- [ ] **Step 6: Test mobile layout**

1. Open tunnel URL on phone browser
2. Verify bottom tab bar with 5 tabs
3. Navigate between Chat, Agents, Git, Workflows, Office
4. Verify PTT button appears when voice is enabled

- [ ] **Step 7: Final commit**

```bash
git add shared/ server/src/ client/src/ client/public/audio-capture-worklet.js docker-compose.voice.yml server/voices/
git commit -m "feat: voice layer + remote control — end-to-end integration"
```

---

## Dependency Installation Summary

```bash
# Server
cd server
npm install whisper-node qrcode jsonwebtoken
npm install -D @types/qrcode @types/jsonwebtoken

# Docker sidecar (optional — for TTS)
docker compose -f docker-compose.voice.yml up -d

# Cloudflare Tunnel binary (optional — for remote access)
# macOS: brew install cloudflare/cloudflare/cloudflared
# Or download from: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
```
