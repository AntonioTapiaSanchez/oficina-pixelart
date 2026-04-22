/**
 * Meeting listener — holds the display-capture permission and the audio
 * stream shared by push-to-talk consumers (meeting-system.ts). The user's
 * own voice lives in meeting-mic.ts.
 *
 * Capture is push-to-talk end-to-end: this module only arms the stream; the
 * PTT modules decide when to record. Previously we ran VAD over the system
 * audio, but whisper hallucinated text on silence (music, ambient noise),
 * so the user now explicitly gates every segment.
 */

import { stopMicPTT, getMicPTTState } from "./meeting-mic";
import { stopSystemPTT, getSystemPTTState } from "./meeting-system";

export type MeetingState = "idle" | "starting" | "listening" | "error";

export interface MeetingCallbacks {
  onState: (state: MeetingState, detail?: string) => void;
  onTranscript: (source: "user" | "others", text: string) => void;
  onError: (message: string) => void;
}

let displayStream: MediaStream | null = null;
let audioStream: MediaStream | null = null;
let currentState: MeetingState = "idle";
let callbacks: MeetingCallbacks | null = null;

function setState(s: MeetingState, detail?: string) {
  currentState = s;
  callbacks?.onState(s, detail);
}

export function isMeetingActive(): boolean {
  return currentState !== "idle" && currentState !== "error";
}

export function getMeetingState(): MeetingState {
  return currentState;
}

/** Stream consumed by meeting-system.ts for its PTT recorder. */
export function getSystemAudioStream(): MediaStream | null {
  return audioStream;
}

export async function startMeeting(cb: MeetingCallbacks): Promise<void> {
  if (isMeetingActive()) return;
  callbacks = cb;
  setState("starting");

  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error("No se capturó audio del sistema. Activa 'Compartir audio' al elegir la fuente.");
    }
    displayStream = stream;
    audioStream = new MediaStream(audioTracks);

    audioTracks[0].addEventListener("ended", () => {
      console.log("[meeting] display audio track ended — stopping meeting");
      stopMeeting();
    });

    setState("listening");
  } catch (err) {
    console.error("[meeting] start failed:", err);
    await stopMeeting();
    setState("error", err instanceof Error ? err.message : String(err));
    callbacks?.onError(err instanceof Error ? err.message : "meeting_start_failed");
  }
}

export async function stopMeeting(): Promise<void> {
  // Cascade: let active PTT recorders flush their final blob before we cut
  // the underlying tracks. Each stop* is idempotent when state is "idle".
  if (getMicPTTState() === "recording") stopMicPTT();
  if (getSystemPTTState() === "recording") stopSystemPTT();

  if (displayStream) {
    displayStream.getTracks().forEach((t) => t.stop());
    displayStream = null;
  }
  if (audioStream) {
    audioStream.getTracks().forEach((t) => t.stop());
    audioStream = null;
  }
  setState("idle");
  callbacks = null;
}
