import { unlinkSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const execFileAsync = promisify(execFile);

let whisperBinary = "";
let whisperModel = "";
let sttAvailable = false;

export async function initSTT(): Promise<boolean> {
  try {
    // Resolve whisper.cpp paths from whisper-node package
    const require = createRequire(import.meta.url);
    const whisperNodeRoot = join(dirname(require.resolve("whisper-node")), "..");
    const cppDir = join(whisperNodeRoot, "lib", "whisper.cpp");
    const binary = join(cppDir, "main");
    const model = join(cppDir, "models", "ggml-small.bin");

    if (!existsSync(binary)) {
      console.warn("[stt] whisper.cpp binary not found at", binary);
      return false;
    }
    if (!existsSync(model)) {
      // Try base model as fallback
      const baseModel = join(cppDir, "models", "ggml-base.bin");
      if (!existsSync(baseModel)) {
        console.warn("[stt] No whisper model found");
        return false;
      }
      whisperModel = baseModel;
      console.log("[stt] Using base model (small not found)");
    } else {
      whisperModel = model;
    }

    whisperBinary = binary;
    sttAvailable = true;
    console.log("[stt] Whisper.cpp ready:", whisperBinary, "model:", whisperModel.split("/").pop());
    return true;
  } catch (err) {
    console.warn("[stt] Whisper.cpp not available:", (err as Error).message);
    sttAvailable = false;
    return false;
  }
}

export function isSTTAvailable(): boolean {
  return sttAvailable;
}

/**
 * Transcribe a WAV file using whisper.cpp binary directly.
 * Forces Spanish language for accurate recognition.
 */
export async function transcribeWav(wavPath: string): Promise<{ text: string; lang: string; confidence: number }> {
  if (!sttAvailable) throw new Error("STT not initialized");

  try {
    const { stdout, stderr } = await execFileAsync(whisperBinary, [
      "-m", whisperModel,
      "-l", "es",
      "-f", wavPath,
      "--no-timestamps",
      "--print-special", "false",
    ], { timeout: 30000 });

    // whisper.cpp outputs text to stdout, timing info to stderr
    const text = stdout
      .replace(/\[_[A-Z0-9_]+_?\d*\]/g, "")  // [_BEG_], [_TT_100], etc.
      .replace(/\[BLANK_AUDIO\]/gi, "")
      .replace(/^[""\s]+|[""\s]+$/g, "")      // strip leading/trailing quotes
      .replace(/\s+/g, " ")
      .trim();

    return { text, lang: "es", confidence: 0.9 };
  } finally {
    if (existsSync(wavPath)) {
      try { unlinkSync(wavPath); } catch {}
    }
  }
}

/**
 * Legacy: transcribe from PCM buffers (wraps in WAV, then calls transcribeWav).
 */
export async function transcribe(pcmChunks: Buffer[]): Promise<{ text: string; lang: string; confidence: number }> {
  const pcm = Buffer.concat(pcmChunks);
  const wavPath = join(tmpdir(), `oficina-stt-${Date.now()}.wav`);
  const wavHeader = createWavHeader(pcm.length, 16000, 1, 16);
  const { writeFileSync } = await import("node:fs");
  writeFileSync(wavPath, Buffer.concat([wavHeader, pcm]));
  return transcribeWav(wavPath);
}

export function createWavHeader(dataSize: number, sampleRate: number, channels: number, bitsPerSample: number): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return header;
}
