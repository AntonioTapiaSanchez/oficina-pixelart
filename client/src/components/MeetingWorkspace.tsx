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

/**
 * Dedicated meeting workspace — opened from the "Reunión" sidebar section.
 * Granola-inspired layout: transcript live on the left, memory and dispatched
 * agents on the right, controls on top. The companion's chat thread stays
 * separate (floating panel) for general Q&A; this workspace is the "session"
 * view focused on a single meeting from start to finish.
 */
export function MeetingWorkspace() {
  const meetingMode = useOfficeStore((s) => s.companionMeetingMode);
  const segments = useOfficeStore((s) => s.companionMeetingSegments);
  const memory = useOfficeStore((s) => s.companionMeetingMemory);
  const dispatches = useOfficeStore((s) => s.companionMeetingDispatches);
  const resumedFrom = useOfficeStore((s) => s.companionMeetingResumedFrom);
  const meetingId = useOfficeStore((s) => s.companionMeetingId);
  const speakOutput = useOfficeStore((s) => s.companionSpeakOutput);
  const companionBusy = useOfficeStore((s) => s.companionBusy);
  const companionThinking = useOfficeStore((s) => s.companionThinking);
  const companionActivity = useOfficeStore((s) => s.companionActivity);
  const setDispatches = useOfficeStore((s) => s.setCompanionMeetingDispatches);
  const setMemory = useOfficeStore((s) => s.setCompanionMeetingMemory);
  const setMeetingId = useOfficeStore((s) => s.setCompanionMeetingId);
  const [meetingState, setMeetingState] = useState<MeetingState>(meetingMode ? "listening" : "idle");
  const [meetingError, setMeetingError] = useState<string | null>(null);
  const [micPTTState, setMicPTTState] = useState<MicPTTState>("idle");
  const [micPTTError, setMicPTTError] = useState<string | null>(null);
  const [systemPTTState, setSystemPTTState] = useState<SystemPTTState>("idle");
  const [systemPTTError, setSystemPTTError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [liveFiles, setLiveFiles] = useState<Array<{ name: string; size: number; mtime: string }>>([]);
  const [liveUploading, setLiveUploading] = useState(false);
  const liveFileInputRef = useRef<HTMLInputElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  // Any PTT in flight should block "Procesar" so we don't analyze mid-capture.
  const ptActive =
    micPTTState === "recording" || micPTTState === "transcribing" ||
    systemPTTState === "recording" || systemPTTState === "transcribing";
  const processing = companionBusy || companionThinking || ptActive;

  // Hydrate dispatches + memory + meetingId when the workspace opens (covers
  // page reload during an active meeting). Also fire a warmup so the first
  // "Procesar" doesn't pay the cold-start cost of LM Studio loading the model.
  useEffect(() => {
    fetch("/api/companion/meeting/state")
      .then((r) => r.json())
      .then((data) => {
        if (data.dispatches) setDispatches(data.dispatches);
        if (data.memory) setMemory(data.memory);
        if (data.status?.meetingId) setMeetingId(data.status.meetingId);
      })
      .catch(() => {});
    fetch("/api/companion/warmup", { method: "POST" }).catch(() => { /* non-critical */ });
  }, [setDispatches, setMemory, setMeetingId]);

  // Keep the live attachments list in sync while the meeting is active.
  const refreshLiveFiles = async () => {
    if (!meetingId) {
      setLiveFiles([]);
      return;
    }
    try {
      const res = await fetch(`/api/companion/meetings/${encodeURIComponent(meetingId)}/files`);
      const data = await res.json();
      setLiveFiles(data.files ?? []);
    } catch {
      /* ignore */
    }
  };
  useEffect(() => {
    refreshLiveFiles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const onUploadLiveFiles = async (fileList: FileList | null) => {
    if (!meetingId || !fileList || fileList.length === 0) return;
    setLiveUploading(true);
    try {
      for (const f of Array.from(fileList)) {
        const form = new FormData();
        form.append("file", f);
        await fetch(`/api/companion/meetings/${encodeURIComponent(meetingId)}/files`, {
          method: "POST",
          body: form,
        });
      }
      await refreshLiveFiles();
    } catch {
      setMeetingError("Falló la subida.");
    } finally {
      setLiveUploading(false);
      if (liveFileInputRef.current) liveFileInputRef.current.value = "";
    }
  };

  const onDeleteLiveFile = async (name: string) => {
    if (!meetingId) return;
    if (!confirm(`¿Borrar ${name}?`)) return;
    await fetch(`/api/companion/meetings/${encodeURIComponent(meetingId)}/files/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
    refreshLiveFiles();
  };

  // Autoscroll transcript to bottom as new segments arrive.
  useEffect(() => {
    if (transcriptRef.current) {
      transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight;
    }
  }, [segments]);

  const toggleMeeting = async () => {
    if (meetingState !== "idle" && meetingState !== "error") {
      await stopMeeting();
      setMeetingState("idle");
      setMeetingError(null);
      await fetch("/api/companion/meeting/stop", { method: "POST" }).catch(() => {});
      await resetAudioContext();
      return;
    }
    setMeetingError(null);
    await fetch("/api/companion/meeting/start", { method: "POST" }).catch(() => {});
    startMeeting({
      onState: (s) => setMeetingState(s as MeetingState),
      onTranscript: () => { /* rendered via WS segments */ },
      onError: (msg) => setMeetingError(msg),
    });
  };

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

  const clearMeeting = async () => {
    await fetch("/api/companion/meeting/clear", { method: "POST" }).catch(() => {});
  };

  const toggleMicPTT = async () => {
    if (micPTTState === "recording") {
      stopMicPTT();
      return;
    }
    setMicPTTError(null);
    await startMicPTT({
      onState: (s) => setMicPTTState(s),
      onError: (msg) => setMicPTTError(msg),
    });
  };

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

  const elapsed = useElapsed(meetingMode ? segments[0]?.timestamp ?? null : null);

  return (
    <div style={styles.root}>
      <div style={styles.toolbar}>
        <Users size={16} style={{ color: meetingMode ? "var(--color-accent)" : "var(--color-text-muted)" }} />
        <div style={styles.title}>
          {meetingMode ? "Reunión en curso" : "Modo reunión"}
          {meetingMode && elapsed && <span style={styles.elapsed}> · {elapsed}</span>}
        </div>
        <StatusPill
          state={meetingState}
          micState={micPTTState}
          systemState={systemPTTState}
          companionBusy={companionBusy}
          companionThinking={companionThinking}
          companionActivity={companionActivity}
        />
        <div style={{ flex: 1 }} />
        <button
          className="rpg-btn-grey"
          style={styles.secondary}
          onClick={() => setHistoryOpen(true)}
          title="Ver reuniones pasadas"
        >
          <Archive size={12} /> Historial
        </button>
        {meetingMode ? (
          <>
            <button
              className="rpg-btn-beige"
              style={{
                ...styles.primary,
                color: micPTTState === "recording" ? "var(--color-error)" : undefined,
                animation: micPTTState === "recording" ? "companion-pulse 1.2s infinite" : undefined,
              }}
              onClick={toggleMicPTT}
              disabled={companionBusy || companionThinking || micPTTState === "transcribing"}
              title={
                micPTTState === "recording" ? "Detener y transcribir"
                : micPTTState === "transcribing" ? "Transcribiendo…"
                : "Grabar tu voz (push-to-talk)"
              }
            >
              {micPTTState === "recording" ? <MicOff size={12} />
                : micPTTState === "transcribing" ? <Loader size={12} style={{ animation: "spin 1s linear infinite" }} />
                : <Mic size={12} />}
              {micPTTState === "recording" ? "Parar mic"
                : micPTTState === "transcribing" ? "Transcribiendo…"
                : "Mi voz"}
            </button>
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
            <input
              ref={liveFileInputRef}
              type="file"
              multiple
              style={{ display: "none" }}
              onChange={(e) => onUploadLiveFiles(e.target.files)}
            />
            <button
              className="rpg-btn-grey"
              style={styles.secondary}
              onClick={() => liveFileInputRef.current?.click()}
              disabled={liveUploading || !meetingId}
              title={!meetingId ? "Reunión no tiene id aún" : liveUploading ? "Subiendo…" : "Adjuntar archivo a esta reunión"}
            >
              {liveUploading ? (
                <Loader size={12} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <Paperclip size={12} />
              )}
              {liveUploading ? "Subiendo…" : liveFiles.length > 0 ? `Adjuntar (${liveFiles.length})` : "Adjuntar"}
            </button>
            <button
              className="rpg-btn-beige"
              style={styles.primary}
              onClick={askProcess}
              disabled={processing}
              title={processing ? "Procesando…" : "Procesar segmentos nuevos"}
            >
              {processing ? <Loader size={12} style={{ animation: "spin 1s linear infinite" }} /> : <Sparkle size={12} />}
              {processing ? "Procesando…" : "Procesar"}
            </button>
            <button className="rpg-btn-grey" style={styles.secondary} onClick={clearMeeting} disabled={processing} title="Limpiar transcript y memoria">
              Limpiar
            </button>
            <button className="rpg-btn-grey" style={{ ...styles.secondary, color: "var(--color-error)" }} onClick={toggleMeeting} disabled={processing}>
              <Square size={12} /> Detener
            </button>
          </>
        ) : (
          <button className="rpg-btn-beige" style={styles.primary} onClick={toggleMeeting} disabled={meetingState === "starting"}>
            {meetingState === "starting" ? <Loader size={12} style={{ animation: "spin 1s linear infinite" }} /> : <Play size={12} />}
            {meetingState === "starting" ? "Iniciando…" : "Iniciar reunión"}
          </button>
        )}
      </div>

      {meetingMode && resumedFrom && (
        <div style={styles.resumeBar}>
          <Archive size={11} /> Continuando desde: <strong>{resumedFrom.title}</strong>
        </div>
      )}
      {meetingError && (
        <div style={styles.errorBar}>
          <AlertCircle size={12} /> {meetingError}
        </div>
      )}
      {micPTTError && (
        <div style={styles.errorBar}>
          <MicOff size={12} /> {micPTTError}
        </div>
      )}
      {systemPTTError && (
        <div style={styles.errorBar}>
          <VolumeX size={12} /> {systemPTTError}
        </div>
      )}

      {!meetingMode && !meetingError && (
        <div style={styles.empty}>
          <Users size={40} style={{ opacity: 0.4 }} />
          <h3 style={{ margin: "12px 0 4px" }}>Reunión con tu equipo</h3>
          <p style={{ margin: 0, maxWidth: 460, textAlign: "center", color: "var(--color-text-muted)" }}>
            Inicia la reunión para compartir la pantalla con audio. Después usa <strong>Mi voz</strong> y <strong>Otros</strong> como push-to-talk: activas lo que quieras capturar cuando la conversación es relevante, y lo pausas cuando deja de serlo.
          </p>
        </div>
      )}

      {meetingMode && (
        <div style={styles.body}>
          <div style={styles.leftCol}>
            <div style={styles.colHeader}>
              <FileText size={12} /> Transcripción en vivo
              <span style={styles.counter}>{segments.length}</span>
            </div>
            <div ref={transcriptRef} style={styles.transcript}>
              {segments.length === 0 ? (
                <div style={styles.waitHint}>Escuchando... habla y los segmentos aparecerán aquí.</div>
              ) : (
                segments.map((s) => <TranscriptLine key={s.id} seg={s} />)
              )}
              {companionActivity && (
                <div style={styles.ghostSegment}>
                  <Loader size={10} style={{ animation: "spin 1s linear infinite", flexShrink: 0 }} />
                  <span style={styles.ghostLabel}>En curso</span>
                  <span style={styles.ghostText}>{companionActivity}</span>
                </div>
              )}
            </div>
          </div>

          <div style={styles.rightCol}>
            <MemorySection title="Resumen" icon={<FileText size={12} />}>
              {memory.summary ? (
                <div style={styles.summaryBody}>{memory.summary}</div>
              ) : (
                <div style={styles.placeholder}>Aparecerá al primer "Procesar".</div>
              )}
            </MemorySection>

            <MemorySection title={`Acciones · ${memory.actionItems.length}`} icon={<CheckSquare size={12} />}>
              {memory.actionItems.length > 0 ? (
                <ul style={styles.list}>
                  {memory.actionItems.map((item, i) => (
                    <li key={i} style={styles.listItem}>· {item}</li>
                  ))}
                </ul>
              ) : (
                <div style={styles.placeholder}>—</div>
              )}
            </MemorySection>

            <MemorySection title={`Preguntas abiertas · ${memory.openQuestions.length}`} icon={<HelpCircle size={12} />}>
              {memory.openQuestions.length > 0 ? (
                <ul style={styles.list}>
                  {memory.openQuestions.map((q, i) => (
                    <li key={i} style={styles.listItem}>· {q}</li>
                  ))}
                </ul>
              ) : (
                <div style={styles.placeholder}>—</div>
              )}
            </MemorySection>

            <MemorySection title={`Agentes · ${dispatches.length}`} icon={<Wrench size={12} />}>
              {dispatches.length > 0 ? (
                <div style={styles.dispatchList}>
                  {dispatches.map((d) => <DispatchRow key={d.sessionId} d={d} />)}
                </div>
              ) : (
                <div style={styles.placeholder}>El compañero aún no ha despachado agentes.</div>
              )}
            </MemorySection>

            <MemorySection title={`Adjuntos · ${liveFiles.length}`} icon={<Paperclip size={12} />}>
              {liveFiles.length > 0 ? (
                <div style={styles.attachList}>
                  {liveFiles.map((f) => (
                    <div key={f.name} style={styles.attachRow}>
                      <Paperclip size={10} style={{ color: "var(--color-text-muted)", flexShrink: 0 }} />
                      <span style={styles.attachName} title={f.name}>{f.name}</span>
                      <span style={styles.attachSize}>{formatAttachSize(f.size)}</span>
                      <a
                        className="rpg-btn-grey"
                        style={{ ...styles.attachBtn, textDecoration: "none" }}
                        href={`/api/companion/meetings/${encodeURIComponent(meetingId ?? "")}/files/${encodeURIComponent(f.name)}`}
                        title="Descargar"
                      >
                        <Download size={9} />
                      </a>
                      <button
                        className="rpg-btn-grey"
                        style={{ ...styles.attachBtn, color: "var(--color-error)" }}
                        onClick={() => onDeleteLiveFile(f.name)}
                        title="Borrar"
                      >
                        <Trash2 size={9} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={styles.placeholder}>Sin adjuntos. Usa el botón "Adjuntar" arriba.</div>
              )}
            </MemorySection>
          </div>
        </div>
      )}
      <style>{`@keyframes spin { from { transform: rotate(0deg);} to { transform: rotate(360deg);} }`}</style>
      {historyOpen && <MeetingHistory onClose={() => setHistoryOpen(false)} />}
    </div>
  );
}

function TranscriptLine({ seg }: { seg: MeetingSegment }) {
  const time = seg.timestamp.slice(11, 16);
  const config = resolveSegmentStyle(seg);
  const Icon = config.Icon;
  return (
    <div style={{ ...styles.segmentRow, ...config.rowStyle }}>
      <span style={styles.segmentTime}>{time}</span>
      <span style={{ ...styles.segmentWho, color: config.whoColor }}>
        <Icon size={10} /> {config.label}
      </span>
      <span style={styles.segmentText}>{seg.text}</span>
    </div>
  );
}

function resolveSegmentStyle(seg: MeetingSegment) {
  switch (seg.source) {
    case "user":
      return { label: "Tú", rowStyle: styles.segmentUser, whoColor: "var(--color-accent)", Icon: User };
    case "others":
      return { label: "Otros", rowStyle: styles.segmentOthers, whoColor: "#b8860b", Icon: Volume2 };
    case "companion":
      return { label: "Compañero", rowStyle: styles.segmentCompanion, whoColor: "#c08cff", Icon: Cpu };
    case "gerente":
      return { label: "Gerente", rowStyle: styles.segmentGerente, whoColor: "var(--color-accent)", Icon: Briefcase };
    case "agent":
      return {
        label: seg.agentName ? `Agente · ${seg.agentName}` : "Agente",
        rowStyle: styles.segmentAgent,
        whoColor: "#5eb4ff",
        Icon: Bot,
      };
  }
}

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

function DispatchRow({ d }: { d: MeetingDispatch }) {
  const StatusIcon = d.status === "done" ? CircleCheck
    : d.status === "error" ? CircleX
    : d.status === "cancelled" ? CircleX
    : d.status === "starting" ? Loader
    : CircleDashed;
  const color = d.status === "done" ? "var(--color-success)"
    : d.status === "error" || d.status === "cancelled" ? "var(--color-error)"
    : "var(--color-accent)";
  const spinning = d.status === "starting" || d.status === "processing";
  return (
    <div style={styles.dispatchRow}>
      <StatusIcon size={12} style={{ color, flexShrink: 0, animation: spinning ? "spin 1s linear infinite" : undefined }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={styles.dispatchTitle}>
          <strong>{d.agentName}</strong>
          <span style={styles.dispatchStatus}>{d.status}</span>
        </div>
        <div style={styles.dispatchPrompt} title={d.prompt}>{d.prompt}</div>
        {d.summary && <div style={styles.dispatchSummary}>{d.summary}</div>}
      </div>
    </div>
  );
}

function MemorySection({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={styles.memoryBox}>
      <div style={styles.memoryHeader}>
        {icon} <span>{title}</span>
      </div>
      <div style={styles.memoryBody}>{children}</div>
    </div>
  );
}

function formatAttachSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function useElapsed(startedAt: string | null): string | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!startedAt) return;
    const id = setInterval(() => tick((t) => t + 1), 10_000);
    return () => clearInterval(id);
  }, [startedAt]);
  if (!startedAt) return null;
  const diff = Date.now() - new Date(startedAt).getTime();
  const mins = Math.floor(diff / 60_000);
  const hours = Math.floor(mins / 60);
  return hours > 0 ? `${hours}h ${mins % 60}m` : `${mins}m`;
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    overflow: "hidden",
    minHeight: 0,
  },
  toolbar: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 14px",
    borderBottom: "1px solid var(--color-border-default)",
    background: "var(--color-bg-subtle)",
  },
  title: {
    fontSize: "var(--font-size-sm)",
    fontWeight: 600,
  },
  elapsed: {
    color: "var(--color-text-muted)",
    fontWeight: 400,
  },
  primary: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "4px 10px",
    fontSize: "var(--font-size-xs)",
  },
  secondary: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "3px 8px",
    fontSize: "var(--font-size-xs)",
  },
  errorBar: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    padding: "6px 14px",
    fontSize: "var(--font-size-xs)",
    color: "var(--color-error)",
    borderBottom: "1px solid var(--color-border-default)",
  },
  resumeBar: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 14px",
    fontSize: "var(--font-size-xs)",
    color: "var(--color-accent)",
    background: "rgba(94, 214, 184, 0.08)",
    borderBottom: "1px solid var(--color-border-default)",
  },
  statusPill: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    marginLeft: 8,
    padding: "2px 8px",
    borderRadius: 10,
    fontSize: "var(--font-size-xs)",
    background: "var(--color-bg)",
    border: "1px solid var(--color-border-subtle)",
    color: "var(--color-text-muted)",
  },
  empty: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  body: {
    flex: 1,
    display: "flex",
    minHeight: 0,
    overflow: "hidden",
  },
  leftCol: {
    flex: "1 1 60%",
    display: "flex",
    flexDirection: "column",
    borderRight: "1px solid var(--color-border-default)",
    minWidth: 0,
  },
  rightCol: {
    flex: "0 0 360px",
    display: "flex",
    flexDirection: "column",
    overflowY: "auto",
    padding: 8,
    gap: 8,
    background: "var(--color-bg-subtle)",
  },
  colHeader: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 12px",
    fontSize: "var(--font-size-xs)",
    color: "var(--color-text-muted)",
    borderBottom: "1px solid var(--color-border-subtle)",
  },
  counter: {
    marginLeft: "auto",
  },
  transcript: {
    flex: 1,
    overflowY: "auto",
    padding: "6px 12px",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    fontSize: "var(--font-size-xs)",
    lineHeight: 1.4,
  },
  waitHint: {
    color: "var(--color-text-muted)",
    padding: 12,
    textAlign: "center",
    fontStyle: "italic",
  },
  segmentRow: {
    display: "flex",
    gap: 8,
    padding: "4px 8px",
    borderRadius: 4,
    alignItems: "start",
  },
  segmentUser: {
    background: "rgba(94, 214, 184, 0.08)",
  },
  segmentOthers: {
    background: "rgba(255, 255, 255, 0.02)",
  },
  segmentCompanion: {
    background: "rgba(192, 140, 255, 0.08)",
    borderLeft: "2px solid #c08cff",
  },
  segmentGerente: {
    background: "rgba(94, 214, 184, 0.10)",
    borderLeft: "3px solid var(--color-accent)",
  },
  segmentAgent: {
    background: "rgba(94, 180, 255, 0.10)",
    borderLeft: "3px solid #5eb4ff",
  },
  segmentTime: {
    color: "var(--color-text-muted)",
    fontSize: 10,
    minWidth: 36,
    paddingTop: 1,
  },
  segmentWho: {
    color: "var(--color-accent)",
    fontSize: 10,
    fontWeight: 600,
    minWidth: 40,
    paddingTop: 1,
  },
  segmentText: {
    flex: 1,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
  memoryBox: {
    background: "var(--color-bg)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: 4,
    overflow: "hidden",
  },
  memoryHeader: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "5px 8px",
    fontSize: "var(--font-size-xs)",
    color: "var(--color-text-muted)",
    background: "var(--color-bg-subtle)",
    borderBottom: "1px solid var(--color-border-subtle)",
  },
  memoryBody: {
    padding: "6px 8px",
  },
  summaryBody: {
    fontSize: "var(--font-size-xs)",
    lineHeight: 1.5,
    whiteSpace: "pre-wrap",
  },
  placeholder: {
    color: "var(--color-text-muted)",
    fontSize: "var(--font-size-xs)",
    fontStyle: "italic",
  },
  list: {
    listStyle: "none",
    padding: 0,
    margin: 0,
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  listItem: {
    fontSize: "var(--font-size-xs)",
    lineHeight: 1.4,
  },
  dispatchList: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  dispatchRow: {
    display: "flex",
    gap: 6,
    padding: 4,
    border: "1px solid var(--color-border-subtle)",
    borderRadius: 4,
  },
  dispatchTitle: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 4,
    fontSize: "var(--font-size-xs)",
  },
  dispatchStatus: {
    color: "var(--color-text-muted)",
    fontSize: 10,
    textTransform: "uppercase",
  },
  dispatchPrompt: {
    fontSize: 10,
    color: "var(--color-text-muted)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  dispatchSummary: {
    fontSize: 10,
    marginTop: 3,
    lineHeight: 1.4,
    color: "var(--color-text)",
  },
  ghostSegment: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "4px 8px",
    borderRadius: 4,
    background: "rgba(94, 214, 184, 0.06)",
    border: "1px dashed var(--color-accent)",
    fontSize: "var(--font-size-xs)",
    color: "var(--color-accent)",
    fontStyle: "italic",
  },
  ghostLabel: {
    fontSize: 10,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    opacity: 0.8,
  },
  ghostText: {
    flex: 1,
  },
  attachList: {
    display: "flex",
    flexDirection: "column",
    gap: 3,
  },
  attachRow: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    padding: "3px 5px",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: 3,
    fontSize: 10,
  },
  attachName: {
    flex: 1,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    minWidth: 0,
  },
  attachSize: {
    color: "var(--color-text-muted)",
    fontSize: 9,
  },
  attachBtn: {
    padding: "2px 5px",
    fontSize: 9,
    display: "inline-flex",
    alignItems: "center",
  },
};
