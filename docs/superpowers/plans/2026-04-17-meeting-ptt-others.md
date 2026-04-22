# Meeting PTT Otros — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace VAD-automatic system-audio capture in meeting mode with a push-to-talk button paralleling "Mi voz", so the user explicitly controls when relevant audio is captured and Whisper no longer hallucinates on silence.

**Architecture:** `meeting-listener.ts` simplifies to a permissions/stream holder for the display capture. A new `meeting-system.ts` mirrors the pattern of `meeting-mic.ts` as PTT over the system audio track. `MeetingWorkspace.tsx` gets a second PTT button (`Otros`), guards on the `Procesar` flow, and updated empty-state copy. No backend changes.

**Tech Stack:** TypeScript, React 19, Zustand (already in use), `MediaRecorder` / `MediaStream` Web APIs. No tests exist for this layer — verification is manual in the dev server, per the spec.

**Spec:** [`docs/superpowers/specs/2026-04-17-meeting-ptt-others-design.md`](../specs/2026-04-17-meeting-ptt-others-design.md)

---

## File Structure

| File | Responsibility | Change |
|------|----------------|--------|
| `client/src/companion-audio/meeting-listener.ts` | Hold display capture permission + stream; expose audio track stream to consumers; cascade stop. | Heavy simplification — drop VAD, pipelines, buffer, `processNowMeeting`. |
| `client/src/companion-audio/meeting-system.ts` | PTT recorder over the system audio track; transcribe on stop; send as `others` segment. | **NEW** — mirror of `meeting-mic.ts`. |
| `client/src/companion-audio/meeting-mic.ts` | PTT recorder over the user mic. | Unchanged (the reference pattern). |
| `client/src/components/MeetingWorkspace.tsx` | Meeting UI. | Add `Otros` button + state, guards in `askProcess`, update empty copy, stop cascading. |

---

## Task 1: Simplify `meeting-listener.ts`

**Files:**
- Modify: `client/src/companion-audio/meeting-listener.ts` (full rewrite of the file)

The new module has three responsibilities: (1) request display capture once, (2) keep the audio stream alive and expose it via a getter, (3) cascade stop when the user ends the meeting or when the track ends. VAD / pipelines / buffers / `processNowMeeting` all go away.

- [ ] **Step 1: Replace the file contents**

Overwrite `client/src/companion-audio/meeting-listener.ts` with:

```ts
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
```

- [ ] **Step 2: Typecheck the client**

Run from the repo root:

```bash
npm run -w client typecheck 2>&1 | tail -40
```

Expected at this point: **typecheck will fail** because `meeting-system.ts` does not yet exist and `MeetingWorkspace.tsx` still imports `processNowMeeting`. These are intentional failures that Tasks 2 and 3 resolve. Note the errors so you can confirm they disappear after Task 3.

- [ ] **Step 3: Commit**

```bash
git add client/src/companion-audio/meeting-listener.ts
git commit -m "refactor: simplify meeting-listener to stream holder, drop VAD + buffers

Preparing to replace automatic VAD capture of system audio with an
explicit push-to-talk button. The listener now only arms the display
stream; capture logic moves to meeting-system.ts.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

Typecheck will be broken until Task 3 finishes — that's expected.

---

## Task 2: Create `meeting-system.ts`

**Files:**
- Create: `client/src/companion-audio/meeting-system.ts`

Mirrors `meeting-mic.ts` almost exactly. Only difference: the source stream comes from `getSystemAudioStream()` (no `getUserMedia`) and the segment label is `"others"`.

- [ ] **Step 1: Create the file**

Write `client/src/companion-audio/meeting-system.ts` with:

```ts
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
```

- [ ] **Step 2: Typecheck the client**

```bash
npm run -w client typecheck 2>&1 | tail -40
```

Expected: still fails, but only because of `MeetingWorkspace.tsx` importing `processNowMeeting`. The circular import between `meeting-listener` and `meeting-system` compiles fine (runtime order is safe — `stopSystemPTT` and `getSystemPTTState` are only called from `stopMeeting`, long after modules have loaded).

- [ ] **Step 3: Commit**

```bash
git add client/src/companion-audio/meeting-system.ts
git commit -m "feat: add meeting-system PTT for system audio capture

Mirror of meeting-mic.ts but consumes the display-capture stream held by
meeting-listener.ts. Posts segments as source=others.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: Wire `Otros` button into `MeetingWorkspace.tsx`

**Files:**
- Modify: `client/src/components/MeetingWorkspace.tsx`

Three edits: swap imports, add a second PTT button + state, adjust guards and the empty-state copy. Uses `Volume2` / `VolumeX` icons already imported.

- [ ] **Step 1: Update imports**

Replace the current imports block (lines 1-11) with:

```ts
import { useEffect, useRef, useState } from "react";
import { useOfficeStore, type MeetingSegment, type MeetingDispatch } from "../store";
import { startMeeting, stopMeeting, type MeetingState } from "../companion-audio/meeting-listener";
import { startMicPTT, stopMicPTT, type MicPTTState } from "../companion-audio/meeting-mic";
import { startSystemPTT, stopSystemPTT, type SystemPTTState } from "../companion-audio/meeting-system";
import { resetAudioContext } from "../audio/audio-queue";
import {
  Users, Square, Play, Sparkle, FileText, CheckSquare, HelpCircle, Wrench,
  AlertCircle, Loader, CircleDashed, CircleCheck, CircleX, Cpu, User, Volume2, VolumeX,
  Mic, MicOff, Bot, Briefcase, Archive, Paperclip, Trash2, Download,
} from "lucide-react";
import { MeetingHistory } from "./MeetingHistory";
```

Two changes: removed `processNowMeeting` from the `meeting-listener` import (it no longer exists), added `meeting-system` imports, added `VolumeX` to the icon set.

- [ ] **Step 2: Add system PTT state hooks**

In `MeetingWorkspace`, find the two existing `micPTT` state lines (around line 36-37):

```ts
  const [micPTTState, setMicPTTState] = useState<MicPTTState>("idle");
  const [micPTTError, setMicPTTError] = useState<string | null>(null);
```

Add two more right after them:

```ts
  const [systemPTTState, setSystemPTTState] = useState<SystemPTTState>("idle");
  const [systemPTTError, setSystemPTTError] = useState<string | null>(null);
```

- [ ] **Step 3: Update the `processing` guard**

Find the line:

```ts
  const processing = meetingState === "processing" || companionBusy || companionThinking;
```

Replace with:

```ts
  // Any PTT in flight should block "Procesar" so we don't analyze mid-capture.
  const ptActive =
    micPTTState === "recording" || micPTTState === "transcribing" ||
    systemPTTState === "recording" || systemPTTState === "transcribing";
  const processing = companionBusy || companionThinking || ptActive;
```

`meetingState === "processing"` goes away — the listener no longer emits that state.

- [ ] **Step 4: Update `askProcess` guards and drop `processNowMeeting`**

Find the `askProcess` function (starts ~line 134). Replace its body with:

```ts
  const askProcess = async () => {
    setMeetingError(null);
    if (ptActive) {
      setMeetingError("Termina la grabación y la transcripción antes de procesar.");
      return;
    }
    const setActivity = useOfficeStore.getState().setCompanionActivity;
    setActivity("Enviando a Qwen…");
    const res = await fetch("/api/companion/meeting/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voice: speakOutput }),
    }).catch(() => null);
    if (res && res.status === 400) {
      setMeetingError("Sin segmentos nuevos para procesar.");
      setActivity(null);
      return;
    }
    const timeoutId = window.setTimeout(() => {
      const s = useOfficeStore.getState();
      if (s.companionBusy || s.companionThinking) {
        s.setCompanionBusy(false);
        s.setCompanionThinking(false);
        setMeetingError("Qwen no respondió en 90 s. Revisa LM Studio y el log del servidor; puedes intentar de nuevo.");
      }
    }, 90_000);
    const pollId = window.setInterval(() => {
      const s = useOfficeStore.getState();
      if (!s.companionBusy && !s.companionThinking) {
        window.clearTimeout(timeoutId);
        window.clearInterval(pollId);
      }
    }, 500);
    window.setTimeout(() => window.clearInterval(pollId), 95_000);
  };
```

Changes: removed the `processNowMeeting()` call and the "Transcribiendo audio pendiente…" activity label; added the `ptActive` guard at the top.

- [ ] **Step 5: Add `toggleSystemPTT` handler**

Find `toggleMicPTT` (around line 178). Add this function immediately below it:

```ts
  const toggleSystemPTT = async () => {
    if (systemPTTState === "recording") {
      stopSystemPTT();
      return;
    }
    setSystemPTTError(null);
    await startSystemPTT({
      onState: (s) => setSystemPTTState(s),
      onError: (msg) => setSystemPTTError(msg),
    });
  };
```

- [ ] **Step 6: Add the `Otros` button in the toolbar**

In the JSX, find the `Mi voz` button (the one with `toggleMicPTT`) — it lives inside the `meetingMode ? (<>` branch of the toolbar. Right after the closing `</button>` of that mic button (just before the `<input ref={liveFileInputRef} …>`), insert this new button:

```tsx
            <button
              className="rpg-btn-beige"
              style={{
                ...styles.primary,
                color: systemPTTState === "recording" ? "var(--color-error)" : undefined,
                animation: systemPTTState === "recording" ? "companion-pulse 1.2s infinite" : undefined,
              }}
              onClick={toggleSystemPTT}
              disabled={companionBusy || companionThinking || systemPTTState === "transcribing"}
              title={
                systemPTTState === "recording" ? "Detener y transcribir el audio del sistema"
                : systemPTTState === "transcribing" ? "Transcribiendo…"
                : "Capturar audio del sistema (push-to-talk)"
              }
            >
              {systemPTTState === "recording" ? <VolumeX size={12} />
                : systemPTTState === "transcribing" ? <Loader size={12} style={{ animation: "spin 1s linear infinite" }} />
                : <Volume2 size={12} />}
              {systemPTTState === "recording" ? "Parar otros"
                : systemPTTState === "transcribing" ? "Transcribiendo…"
                : "Otros"}
            </button>
```

Leave the `Mi voz` button's own `disabled` logic as-is — each button disables independently based on its own state; they do **not** block each other, so the user can start one while the other is already recording.

- [ ] **Step 7: Add system PTT error bar**

Find the `micPTTError` error bar block:

```tsx
      {micPTTError && (
        <div style={styles.errorBar}>
          <MicOff size={12} /> {micPTTError}
        </div>
      )}
```

Add right after it:

```tsx
      {systemPTTError && (
        <div style={styles.errorBar}>
          <VolumeX size={12} /> {systemPTTError}
        </div>
      )}
```

- [ ] **Step 8: Update the empty-state copy**

Find the `{!meetingMode && !meetingError && (` block and replace the `<p>` body:

```tsx
          <p style={{ margin: 0, maxWidth: 460, textAlign: "center", color: "var(--color-text-muted)" }}>
            Inicia la reunión para compartir la pantalla con audio. Después usa <strong>Mi voz</strong> y <strong>Otros</strong> como push-to-talk: activas lo que quieras capturar cuando la conversación es relevante, y lo pausas cuando deja de serlo.
          </p>
```

- [ ] **Step 9: Update `StatusPill` to surface system PTT state**

Find the `StatusPill` function signature and its label logic (around line 455). Replace the whole function with:

```tsx
function StatusPill({ state, micState, systemState, companionBusy, companionThinking, companionActivity }: {
  state: MeetingState;
  micState: MicPTTState;
  systemState: SystemPTTState;
  companionBusy: boolean;
  companionThinking: boolean;
  companionActivity: string | null;
}) {
  let label: string | null = null;
  if (companionActivity) label = companionActivity;
  else if (state === "starting") label = "Conectando pantalla";
  else if (micState === "recording" && systemState === "recording") label = "Grabando mic + otros";
  else if (micState === "recording") label = "Grabando tu voz";
  else if (systemState === "recording") label = "Grabando otros";
  else if (micState === "transcribing" || systemState === "transcribing") label = "Transcribiendo";
  else if (companionThinking) label = "Compañero razonando";
  else if (companionBusy) label = "Compañero respondiendo";
  if (!label) return null;
  return (
    <div style={styles.statusPill}>
      <Loader size={11} style={{ animation: "spin 1s linear infinite" }} />
      <span>{label}</span>
    </div>
  );
}
```

Then update the single `<StatusPill …/>` usage in the toolbar to pass `systemState={systemPTTState}`:

```tsx
        <StatusPill
          state={meetingState}
          micState={micPTTState}
          systemState={systemPTTState}
          companionBusy={companionBusy}
          companionThinking={companionThinking}
          companionActivity={companionActivity}
        />
```

- [ ] **Step 10: Typecheck and run the client**

```bash
npm run -w client typecheck 2>&1 | tail -20
```

Expected: clean. If anything remains about `processNowMeeting` or `"processing"` state, track it down — those references must be gone.

Then start the dev server (server + client) in another terminal per the project convention:

```bash
npm run dev
```

- [ ] **Step 11: Commit**

```bash
git add client/src/components/MeetingWorkspace.tsx
git commit -m "feat(meeting): add 'Otros' PTT button for system audio capture

Parallel to 'Mi voz'. Both PTT buttons operate independently so the user
can record just mic, just system, or both. Removes auto-VAD on system
audio — user gates every segment explicitly, which eliminates whisper
hallucinations during silence.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: Manual verification

No unit tests exist for this UI layer. Run the dev server and walk through the spec's test cases in a real browser session.

**Files:** none (pure verification)

- [ ] **Step 1: Start the app**

```bash
npm run dev
```

Open `http://localhost:5173`, click the `Users` (reunión) button to open the meeting workspace.

- [ ] **Step 2: Scenarios (spec §Testing)**

Work through each one and confirm the observed behavior:

1. Click **Iniciar reunión** → browser prompts for screen share with audio. After granting, state goes to `listening`. No button pulses red yet — nothing is recording.
2. Click **Otros** only → button turns red and pulses. Play audio in the shared tab for ~5 s. Click again. After a beat, an `others` segment appears in the transcript with the transcription.
3. Click **Mi voz** only → same pattern, `user` segment appears.
4. Click both **Otros** and **Mi voz** at the same time → both pulse red. Speak into the mic while video plays. Stop both. Two distinct segments appear.
5. While **Otros** is recording, click **Detener** (meeting) → the meeting ends cleanly, the partial blob gets transcribed and posted, no recorders are left orphaned (check the browser console — no `MediaRecorder` errors).
6. Close the screen-share pop-up ("Stop sharing") while **Otros** is recording → an error appears in the status bar, the recorder is released.
7. Leave both buttons idle for 5 minutes → transcript stays empty. This is the regression fix: no more hallucinated music/noise.
8. Click **Procesar** while **Otros** is recording → inline error ("Termina la grabación y la transcripción antes de procesar."), no network call to `/analyze`.

- [ ] **Step 3: Commit if any follow-up fixes were needed**

If steps surfaced issues that required code tweaks, commit them with a clear message. Otherwise skip.

---

## Self-Review

- **Spec §Arquitectura** → Task 1 + 2 + 3 cover the three files named. ✓
- **Spec §Módulo nuevo** → Task 2 creates `meeting-system.ts` with the exact signature shapes (`SystemPTTState`, `startSystemPTT`, `stopSystemPTT`, `getSystemPTTState`), consumes `getSystemAudioStream()`, posts `"others"` segments. ✓
- **Spec §Simplificación de meeting-listener** → Task 1 drops VAD / pipelines / `processNowMeeting` and keeps `startMeeting` / `stopMeeting` / `ended` listener; adds `getSystemAudioStream()`. ✓
- **Spec §UI** → Task 3 adds the `Otros` button, parallel state, disabled logic that does NOT cross-block the mic button (matching the user's requirement that both buttons be independently toggleable). ✓
- **Spec §Empty state copy** → Task 3 Step 8. ✓
- **Spec §Procesar guards** → Task 3 Step 4 blocks analysis while any PTT is in `recording` or `transcribing`. ✓
- **Spec §Error states (displayStream ends)** → Task 1 keeps the `ended` listener; Task 2 sets `systemPTTState` to error via `recorder.onerror`. ✓
- **Spec §Stop cascade** → Task 1 `stopMeeting` calls `stopSystemPTT()` / `stopMicPTT()` if they are recording, so partial blobs flush through each PTT's own `onstop`. ✓
- **Testing §7 scenarios** → Task 4 walks all of them. ✓
- **Type consistency:** `SystemPTTState` used in `meeting-system.ts` (Task 2) and imported in `MeetingWorkspace.tsx` (Task 3) — same name in both. `getSystemAudioStream` defined in Task 1 and consumed in Task 2 — same name. `processNowMeeting` removed in Task 1 and its import scrubbed in Task 3. ✓
- **Placeholder scan:** No TBDs, no "add error handling", every code step includes the exact code. ✓
