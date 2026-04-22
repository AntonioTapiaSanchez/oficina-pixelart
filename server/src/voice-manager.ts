import type { WebSocket } from "ws";
import type { VoiceConfig, VoiceSpeechMeta } from "@oficina/shared";
import { DEFAULT_VOICE_CONFIG } from "@oficina/shared";
import { synthesizeVerbal, shouldSynthesize } from "./voice-synthesis.js";
import { textToSpeech, isTTSAvailable } from "./tts-client.js";
import { initSTT, transcribe, isSTTAvailable } from "./stt-handler.js";
import { broadcast, broadcastBinary, voiceMessageHandlers } from "./ws.js";

let voiceConfig: VoiceConfig = { ...DEFAULT_VOICE_CONFIG };
let ttsAvailable = false;

export async function initVoiceManager(): Promise<void> {
  ttsAvailable = await isTTSAvailable();
  if (ttsAvailable) {
    console.log("[voice] Chatterbox TTS sidecar detected on :4123");
  } else {
    console.log("[voice] Chatterbox TTS not available — voice output disabled");
  }
  await initSTT();
  voiceMessageHandlers.onVoiceMessage = handleVoiceMessage;
  voiceMessageHandlers.onAudioChunk = handleAudioChunk;
}

export function classifyPriority(text: string): "approval" | "error" | "completion" | "explanation" {
  const lower = text.toLowerCase();
  if (
    lower.includes("permiso") ||
    lower.includes("aprobación") ||
    lower.includes("te parece") ||
    lower.includes("permission") ||
    lower.includes("approve")
  )
    return "approval";
  if (
    lower.includes("error") ||
    lower.includes("falló") ||
    lower.includes("failed") ||
    lower.includes("crash")
  )
    return "error";
  if (
    lower.includes("done") ||
    lower.includes("listo") ||
    lower.includes("terminé") ||
    lower.includes("complete") ||
    lower.includes("passing")
  )
    return "completion";
  return "explanation";
}

export function isVoiceEnabledForChat(config: VoiceConfig, chatId: string): boolean {
  if (chatId in config.perChat) return config.perChat[chatId];
  return config.globalEnabled;
}

export function getVoiceConfig(): VoiceConfig {
  return { ...voiceConfig };
}

export function updateVoiceConfig(update: Partial<VoiceConfig>): void {
  voiceConfig = { ...voiceConfig, ...update };
  broadcast({ type: "voice:config-changed", config: voiceConfig } as any);
}

export async function processForVoice(params: {
  agentId: string;
  chatId: string;
  agentName: string;
  role: string;
  archetype: string;
  gender: 'male' | 'female';
  responseText: string;
  voiceName: string;
}): Promise<void> {
  // No server-side config check — if the agent included a ```voice block, process it.
  // The client decides whether to play the audio (via its local toggle).
  if (!shouldSynthesize(params.responseText)) {
    return;
  }

  console.log(`[voice] Synthesizing verbal summary...`);
  const verbalText = await synthesizeVerbal(
    params.agentName,
    params.role,
    params.responseText,
    params.archetype
  );
  if (!verbalText) { console.log(`[voice] No verbal text generated`); return; }
  console.log(`[voice] Verbal: "${verbalText.substring(0, 80)}..."`)

  const priority = classifyPriority(verbalText);

  if (ttsAvailable) {
    try {
      const audioBuffer = await textToSpeech(verbalText, {
        voice: params.voiceName,
        gender: params.gender,
        speed: voiceConfig.speed,
      });

      console.log(`[voice] Edge TTS generated ${audioBuffer.length} bytes of audio`);
      const speechId = `${params.agentId}-${Date.now()}`;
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
      broadcastBinary(audioBuffer);
    } catch (err) {
      console.error("[voice] TTS failed:", err);
      broadcast({
        type: "voice:speech-meta",
        speechId: `${params.agentId}-${Date.now()}`,
        agentId: params.agentId,
        chatId: params.chatId,
        text: verbalText,
        duration: 0,
        priority,
      } as any);
    }
  } else {
    broadcast({
      type: "voice:speech-meta",
      speechId: `${params.agentId}-${Date.now()}`,
      agentId: params.agentId,
      chatId: params.chatId,
      text: verbalText,
      duration: 0,
      priority,
    } as any);
  }
}

function estimateDuration(text: string): number {
  const words = text.split(/\s+/).length;
  return Math.ceil((words / 150) * 60);
}

const audioBuffers = new WeakMap<WebSocket, Buffer[]>();

function handleAudioChunk(ws: WebSocket, data: Buffer): void {
  if (!audioBuffers.has(ws)) audioBuffers.set(ws, []);
  audioBuffers.get(ws)!.push(data);
  const count = audioBuffers.get(ws)!.length;
  if (count === 1 || count % 20 === 0) {
    console.log(`[voice] Audio chunk #${count} received (${data.length} bytes)`);
  }
}

function handleVoiceMessage(ws: WebSocket, msg: Record<string, unknown>): void {
  if (msg.type === "voice:audio-end") {
    const chunks = audioBuffers.get(ws) || [];
    audioBuffers.delete(ws);

    console.log(`[voice] Audio end received. Chunks: ${chunks.length}, STT available: ${isSTTAvailable()}`);
    if (chunks.length === 0 || !isSTTAvailable()) return;

    const totalBytes = chunks.reduce((sum, c) => sum + c.length, 0);
    console.log(`[voice] Transcribing ${chunks.length} chunks (${totalBytes} bytes total)...`);

    transcribe(chunks)
      .then((result) => {
        console.log(`[voice] Transcription result: "${result.text}"`);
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
  } else if (msg.type === "voice:speech-skip") {
    broadcast(msg as any);
  } else if (msg.type === "voice:config-update") {
    updateVoiceConfig(msg.config as Partial<VoiceConfig>);
  }
}
