import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import type { Gender } from "@oficina/shared";

/**
 * Edge TTS voice mapping per archetype + gender.
 * Free Microsoft neural voices — no API key needed.
 * Each archetype has a distinct male AND female voice.
 */
const ARCHETYPE_VOICES: Record<string, { male: string; female: string }> = {
  detective: { male: "es-CO-GonzaloNeural",  female: "es-CO-SalomeNeural" },   // Colombiano(a), serio(a)
  builder:   { male: "es-MX-JorgeNeural",    female: "es-MX-DaliaNeural" },    // Mexicano(a), energético(a)
  runner:    { male: "es-CU-ManuelNeural",    female: "es-CO-SalomeNeural" },   // Rápido(a), directo(a)
  sentinel:  { male: "es-ES-AlvaroNeural",    female: "es-ES-ElviraNeural" },   // Español(a), formal
  scholar:   { male: "es-AR-TomasNeural",     female: "es-MX-DaliaNeural" },    // Calmado(a), sabio(a)
  mechanic:  { male: "es-AR-TomasNeural",     female: "es-AR-ElenaNeural" },    // Argentino(a), práctico(a)
  operative: { male: "es-CO-GonzaloNeural",   female: "es-ES-ElviraNeural" },   // Versátil
};

const DEFAULT_VOICE_MALE = "es-CO-GonzaloNeural";
const DEFAULT_VOICE_FEMALE = "es-CO-SalomeNeural";

// Cache TTS instances per voice to avoid re-init
const ttsInstances = new Map<string, MsEdgeTTS>();

export interface TTSOptions {
  voice: string; // archetype name or direct Edge voice name
  gender?: Gender;
  speed?: number;
}

/**
 * Edge TTS is always available — no Docker, no GPU, no API key.
 */
export async function isTTSAvailable(): Promise<boolean> {
  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(DEFAULT_VOICE_MALE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the Edge voice name for an archetype + gender.
 */
export function getVoiceForArchetype(archetype: string, gender: Gender = 'male'): string {
  const pair = ARCHETYPE_VOICES[archetype];
  if (pair) return pair[gender];
  return gender === 'female' ? DEFAULT_VOICE_FEMALE : DEFAULT_VOICE_MALE;
}

/**
 * Get or create a cached TTS instance for a voice.
 */
async function getTTSInstance(voiceName: string): Promise<MsEdgeTTS> {
  if (ttsInstances.has(voiceName)) {
    return ttsInstances.get(voiceName)!;
  }
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
  ttsInstances.set(voiceName, tts);
  return tts;
}

/**
 * Converts text to speech audio using Microsoft Edge TTS.
 * Returns audio as a Buffer (MP3 format).
 */
export async function textToSpeech(
  text: string,
  options: TTSOptions
): Promise<Buffer> {
  const gender = options.gender || 'male';
  const pair = ARCHETYPE_VOICES[options.voice];
  const voiceName = pair ? pair[gender] : (options.voice || (gender === 'female' ? DEFAULT_VOICE_FEMALE : DEFAULT_VOICE_MALE));
  const tts = await getTTSInstance(voiceName);

  const { audioStream } = await tts.toStream(text);
  const chunks: Buffer[] = [];
  for await (const chunk of audioStream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
