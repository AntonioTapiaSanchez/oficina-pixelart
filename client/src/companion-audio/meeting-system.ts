/**
 * Meeting system — push-to-talk capture of the system audio track held by
 * meeting-listener.ts. Mirrors meeting-mic.ts so the UI has two symmetric
 * controls: "Mi voz" (mic) and "Otros" (system). The user decides when each
 * one records; we no longer run VAD on the system stream because it caused
 * whisper hallucinations on silence / music.
 */

import { getSystemAudioStream } from "./meeting-listener";

export type SystemPTTState = "idle" | "recording" | "transcribing" | "error";

export interface SystemPTTCallbacks {
  onState: (state: SystemPTTState, detail?: string) => void;
  onError: (message: string) => void;
}

interface Session {
  recorder: MediaRecorder;
  chunks: Blob[];
}

let session: Session | null = null;
let callbacks: SystemPTTCallbacks | null = null;
let currentState: SystemPTTState = "idle";

function setState(s: SystemPTTState, detail?: string) {
  currentState = s;
  callbacks?.onState(s, detail);
}

export function getSystemPTTState(): SystemPTTState {
  return currentState;
}

function pickMimeType(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const m of candidates) if (MediaRecorder.isTypeSupported(m)) return m;
  return "";
}

export async function startSystemPTT(cb: SystemPTTCallbacks): Promise<void> {
  if (currentState !== "idle" && currentState !== "error") return;
  callbacks = cb;

  const stream = getSystemAudioStream();
  if (!stream) {
    setState("error", "no_system_stream");
    callbacks?.onError("La reunión no está activa — inicia la reunión primero.");
    return;
  }

  try {
    const mimeType = pickMimeType();
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);
    const chunks: Blob[] = [];

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    recorder.onerror = () => {
      setState("error", "recorder_error");
      callbacks?.onError("Error de grabación del audio del sistema");
      session = null;
    };

    recorder.onstop = async () => {
      session = null;

      if (chunks.length === 0) {
        setState("idle");
        callbacks = null;
        return;
      }

      setState("transcribing");
      try {
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        const text = await transcribeBlob(blob);
        if (text.trim().length > 0) {
          await sendSegment("others", text.trim());
        }
      } catch (err) {
        console.error("[system-ptt] transcribe failed:", err);
        callbacks?.onError(err instanceof Error ? err.message : "transcribe_failed");
      } finally {
        setState("idle");
        callbacks = null;
      }
    };

    session = { recorder, chunks };
    recorder.start();
    setState("recording");
  } catch (err) {
    console.error("[system-ptt] start failed:", err);
    setState("error", err instanceof Error ? err.message : String(err));
    callbacks?.onError(err instanceof Error ? err.message : "system_ptt_start_failed");
  }
}

export function stopSystemPTT(): void {
  if (!session) {
    setState("idle");
    callbacks = null;
    return;
  }
  if (session.recorder.state === "recording") {
    session.recorder.stop();
  }
}

async function transcribeBlob(blob: Blob): Promise<string> {
  const formData = new FormData();
  const filename = blob.type.includes("mp4") ? "segment.m4a" : "segment.webm";
  formData.append("audio", blob, filename);
  const res = await fetch("/api/voice/transcribe", { method: "POST", body: formData });
  if (!res.ok) throw new Error(`transcribe HTTP ${res.status}`);
  const data = (await res.json()) as { text?: string; error?: string };
  if (data.error) throw new Error(data.error);
  return data.text ?? "";
}

async function sendSegment(source: "others", text: string): Promise<void> {
  await fetch("/api/companion/meeting-segment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source, text }),
  }).catch((err) => console.error("[system-ptt] segment POST failed:", err));
}
