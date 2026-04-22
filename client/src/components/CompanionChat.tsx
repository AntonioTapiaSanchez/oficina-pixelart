import { useEffect, useMemo, useRef, useState } from "react";
import { useOfficeStore, type CompanionMessage, type CompanionAttachment } from "../store";
import { fileToAttachment } from "../companion-audio/attach";
import { panelStyle } from "../styles/themeStyles";
import { EscalateButton } from "./EscalateButton";
import { startListener, stopListener } from "../companion-audio/listener";
import { Cpu, X, Send, Trash2, Square, Wrench, Sparkles, Mic, MicOff, Loader, Users, Volume2, VolumeX, ChevronDown, ChevronRight, Paperclip, FileText, Image as ImageIcon, Briefcase, Info } from "lucide-react";

// The companion emits a ```voice block as a hint for the TTS pipeline. Strip
// it from the rendered text so the user sees a clean response.
const VOICE_BLOCK_RE = /```voice\s*\n([\s\S]*?)\n\s*```/i;
function splitVoiceBlock(content: string): { text: string; spoken: string | null } {
  const match = content.match(VOICE_BLOCK_RE);
  if (!match) return { text: content, spoken: null };
  const text = content.replace(VOICE_BLOCK_RE, "").trim();
  return { text, spoken: match[1].trim() };
}

type ListenState = "idle" | "starting" | "listening" | "speech" | "transcribing" | "error";

const MEETING_SECTION = "reunion" as const;

/**
 * Floating panel docked right. Holds the companion conversation (local Gemma 4).
 * Runs fully in parallel with the gerente chat — both threads are independent.
 */
export function CompanionChat() {
  const theme = useOfficeStore((s) => s.theme);
  const open = useOfficeStore((s) => s.companionOpen);
  const messages = useOfficeStore((s) => s.companionMessages);
  const busy = useOfficeStore((s) => s.companionBusy);
  const thinking = useOfficeStore((s) => s.companionThinking);
  const lmAvailable = useOfficeStore((s) => s.companionLmStudioAvailable);
  const modelId = useOfficeStore((s) => s.companionModelId);
  const modelLoaded = useOfficeStore((s) => s.companionModelLoaded);
  const setOpen = useOfficeStore((s) => s.setCompanionOpen);
  const replace = useOfficeStore((s) => s.replaceCompanionMessages);
  const setLm = useOfficeStore((s) => s.setCompanionLmStudioAvailable);
  const setModelStatus = useOfficeStore((s) => s.setCompanionModelStatus);

  const meetingMode = useOfficeStore((s) => s.companionMeetingMode);
  const setActiveSidebar = useOfficeStore((s) => s.setActiveSidebarSection);
  const speakOutput = useOfficeStore((s) => s.companionSpeakOutput);
  const setSpeakOutput = useOfficeStore((s) => s.setCompanionSpeakOutput);
  const [draft, setDraft] = useState("");
  const [listenState, setListenState] = useState<ListenState>("idle");
  const [listenError, setListenError] = useState<string | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<CompanionAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Load history + status once when panel opens. Also fire a warmup so the
  // FIRST user message doesn't pay the 5-30s LM Studio cold-start cost —
  // the warmup runs in parallel with the user reading/typing.
  useEffect(() => {
    if (!open) return;
    fetch("/api/companion/status")
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.history)) replace(data.history);
        setLm(Boolean(data.lmStudio));
        if (typeof data.modelId === "string") {
          setModelStatus({ modelId: data.modelId, modelLoaded: Boolean(data.modelLoaded) });
        }
      })
      .catch(() => {});
    fetch("/api/companion/warmup", { method: "POST" }).catch(() => { /* non-critical */ });
  }, [open, replace, setLm]);

  // Autoscroll
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, thinking]);

  const send = async () => {
    const text = draft.trim();
    if ((!text && pendingAttachments.length === 0) || busy) return;
    const attachmentsToSend = pendingAttachments;
    setDraft("");
    setPendingAttachments([]);
    setAttachError(null);
    try {
      await fetch("/api/companion/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          voice: speakOutput,
          attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
        }),
      });
    } catch {
      /* errors surface via WS */
    }
  };

  const onAttach = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAttachError(null);
    const next: CompanionAttachment[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      const { attachment, error } = await fileToAttachment(file);
      if (attachment) next.push(attachment);
      if (error) errors.push(error);
    }
    if (next.length > 0) setPendingAttachments((prev) => [...prev, ...next]);
    if (errors.length > 0) setAttachError(errors.join(" · "));
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeAttachment = (idx: number) => {
    setPendingAttachments((prev) => prev.filter((_, i) => i !== idx));
  };

  const abort = async () => {
    try {
      await fetch("/api/companion/abort", { method: "POST" });
    } catch {}
  };

  const clear = async () => {
    try {
      await fetch("/api/companion/clear", { method: "POST" });
    } catch {}
  };

  const toggleListen = async () => {
    if (listenState !== "idle" && listenState !== "error") {
      await stopListener();
      setListenState("idle");
      setListenError(null);
      return;
    }
    setListenError(null);
    startListener({
      onState: (s) => setListenState(s as ListenState),
      onTranscript: () => {
        /* rendered via WS once /api/companion/message fires */
      },
      onError: (msg) => {
        setListenError(msg);
      },
    });
  };

  // Make sure the mic is released when the panel is closed.
  useEffect(() => {
    if (!open && listenState !== "idle") {
      stopListener();
      setListenState("idle");
    }
  }, [open, listenState]);

  const openMeetingWorkspace = () => {
    setActiveSidebar(MEETING_SECTION);
  };

  if (!open) return null;

  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  return (
    <div style={{ ...styles.panel, ...panelStyle(theme) }}>
      <style>{`
        @keyframes companion-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
      <div style={styles.header}>
        <Cpu size={14} />
        <strong style={{ fontSize: "var(--font-size-sm)" }}>Compañero</strong>
        <ModelIndicator lmAvailable={lmAvailable} modelId={modelId} modelLoaded={modelLoaded} />
        <div style={{ flex: 1 }} />
        <button
          className={btnClass}
          style={{ ...styles.iconBtn, color: speakOutput ? "var(--color-accent)" : undefined }}
          onClick={() => setSpeakOutput(!speakOutput)}
          title={speakOutput ? "Altavoz encendido — click para silenciar" : "Altavoz apagado — click para que hable"}
        >
          {speakOutput ? <Volume2 size={12} /> : <VolumeX size={12} />}
        </button>
        <button
          className={btnClass}
          style={{ ...styles.iconBtn, color: meetingMode ? "var(--color-accent)" : undefined }}
          onClick={openMeetingWorkspace}
          title="Abrir espacio de reunión"
        >
          <Users size={12} />
        </button>
        <ListenButton state={listenState} onToggle={toggleListen} btnClass={btnClass} />
        <button className={btnClass} style={styles.iconBtn} onClick={clear} title="Limpiar conversación">
          <Trash2 size={12} />
        </button>
        <button className={btnClass} style={styles.iconBtn} onClick={() => setOpen(false)} title="Cerrar">
          <X size={12} />
        </button>
      </div>
      {listenError && (
        <div style={styles.errorBar}>
          <MicOff size={11} /> {listenError}
        </div>
      )}

      <div ref={listRef} style={styles.list}>
        {messages.length === 0 && !thinking && (
          <div style={styles.empty}>
            <Sparkles size={14} /> Compañero local listo. Pregunta, anota o delega.
          </div>
        )}
        {messages.map((m) => (
          <CompanionBubble key={m.id} msg={m} />
        ))}
        {thinking && (
          <div style={{ ...styles.thinkingRow }}>
            <span style={styles.dot} />
            <span style={styles.dot} />
            <span style={styles.dot} />
          </div>
        )}
      </div>

      {pendingAttachments.length > 0 && (
        <div style={styles.attachRow}>
          {pendingAttachments.map((att, i) => (
            <div key={`${att.name}-${i}`} style={styles.attachChip} title={att.name}>
              {att.kind === "image" ? <ImageIcon size={10} /> : <FileText size={10} />}
              <span style={styles.attachName}>{att.name}</span>
              <button
                style={styles.attachRemove}
                onClick={() => removeAttachment(i)}
                title="Quitar adjunto"
              >×</button>
            </div>
          ))}
        </div>
      )}
      {attachError && (
        <div style={styles.errorBar}>
          <Paperclip size={11} /> {attachError}
        </div>
      )}
      <div style={styles.inputRow}>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,text/*,.md,.json,.yaml,.yml,.ts,.tsx,.js,.jsx,.py,.sql,.env,.log,.csv"
          style={{ display: "none" }}
          onChange={(e) => onAttach(e.target.files)}
        />
        <button
          className={btnClass}
          style={styles.sendBtn}
          onClick={() => fileInputRef.current?.click()}
          disabled={busy || !lmAvailable}
          title="Adjuntar imagen o archivo de texto"
        >
          <Paperclip size={14} />
        </button>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={busy ? "Procesando…" : lmAvailable ? "Habla con el compañero…" : "LM Studio no disponible"}
          style={styles.textarea}
          disabled={busy || !lmAvailable}
        />
        {busy ? (
          <button className={btnClass} style={styles.sendBtn} onClick={abort} title="Detener">
            <Square size={14} />
          </button>
        ) : (
          <button
            className={btnClass}
            style={styles.sendBtn}
            onClick={send}
            disabled={(!draft.trim() && pendingAttachments.length === 0) || !lmAvailable}
            title="Enviar (Enter)"
          >
            <Send size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

function ModelIndicator({
  lmAvailable,
  modelId,
  modelLoaded,
}: {
  lmAvailable: boolean;
  modelId: string | null;
  modelLoaded: boolean;
}) {
  if (!lmAvailable) {
    return (
      <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)" }}>
        LM Studio off
      </span>
    );
  }
  const shortName = shortenModelId(modelId);
  const statusLabel = modelLoaded ? "listo" : "cargando…";
  const color = modelLoaded ? "var(--color-success)" : "var(--color-warning)";
  const animation = modelLoaded ? undefined : "companion-pulse 1.6s infinite";
  return (
    <span
      title={modelId ?? "Modelo del compañero"}
      style={{ fontSize: "var(--font-size-xs)", color, animation, display: "inline-flex", alignItems: "center", gap: 4 }}
    >
      {shortName} · {statusLabel}
    </span>
  );
}

function shortenModelId(id: string | null): string {
  if (!id) return "modelo";
  // Drop quantization / packaging suffixes (-mlx, -gguf, -q4…) and keep the
  // first two dash-separated segments — enough to be recognizable without
  // hogging the header.
  const cleaned = id.replace(/-(mlx|gguf|q\d+[^-]*)$/i, "");
  const parts = cleaned.split("-");
  if (parts.length <= 2) return cleaned;
  return parts.slice(0, 2).join("-");
}

function ListenButton({
  state,
  onToggle,
  btnClass,
}: {
  state: ListenState;
  onToggle: () => void;
  btnClass: string;
}) {
  const active = state !== "idle" && state !== "error";
  const label: Record<ListenState, string> = {
    idle: "Activar micrófono",
    starting: "Iniciando micrófono...",
    listening: "Escuchando",
    speech: "Hablas...",
    transcribing: "Transcribiendo...",
    error: "Error de micrófono",
  };
  const color: Record<ListenState, string | undefined> = {
    idle: undefined,
    starting: "var(--color-warning)",
    listening: "var(--color-success)",
    speech: "var(--color-accent)",
    transcribing: "var(--color-warning)",
    error: "var(--color-error)",
  };
  const Icon =
    state === "starting" || state === "transcribing" ? Loader :
    active ? MicOff : Mic;
  return (
    <button
      className={btnClass}
      style={{
        ...styles.iconBtn,
        color: color[state],
        animation: state === "speech" ? "companion-pulse 1s infinite" : state === "starting" || state === "transcribing" ? "spin 1s linear infinite" : undefined,
      }}
      onClick={onToggle}
      title={label[state]}
    >
      <Icon size={12} />
    </button>
  );
}

function CompanionBubble({ msg }: { msg: CompanionMessage }) {
  if (msg.role === "user") {
    return (
      <div style={{ ...styles.bubble, ...styles.userBubble }}>
        {msg.content && <div style={styles.bubbleBody}>{msg.content}</div>}
        {msg.attachments && msg.attachments.length > 0 && (
          <div style={styles.bubbleAttachments}>
            {msg.attachments.map((att, i) => (
              <div key={`${att.name}-${i}`} style={styles.attachChip} title={att.name}>
                {att.kind === "image" ? <ImageIcon size={10} /> : <FileText size={10} />}
                <span style={styles.attachName}>{att.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
  if (msg.role === "tool") {
    return <ToolBubble msg={msg} />;
  }
  return <AssistantBubble msg={msg} />;
}

type BubbleAuthor = {
  label: string;
  Icon: typeof Cpu;
  color: string;
  bubbleStyle: React.CSSProperties;
};

function resolveAuthor(source: CompanionMessage["source"]): BubbleAuthor {
  if (source === "gerente") {
    return {
      label: "Gerente",
      Icon: Briefcase,
      color: "var(--color-accent)",
      bubbleStyle: styles.gerenteBubble,
    };
  }
  if (source === "system") {
    return {
      label: "Sistema",
      Icon: Info,
      color: "var(--color-text-muted)",
      bubbleStyle: styles.systemBubble,
    };
  }
  return {
    label: "Compañero",
    Icon: Cpu,
    color: "var(--color-text-muted)",
    bubbleStyle: styles.assistantBubble,
  };
}

function AssistantBubble({ msg }: { msg: CompanionMessage }) {
  const { text, spoken } = useMemo(() => splitVoiceBlock(msg.content || ""), [msg.content]);
  const hasToolCalls = msg.toolCalls && msg.toolCalls.length > 0;
  const hasText = text.trim().length > 0;
  const author = resolveAuthor(msg.source);
  const Icon = author.Icon;
  return (
    <div style={{ ...styles.bubble, ...author.bubbleStyle }}>
      <div style={{ ...styles.bubbleAuthor, color: author.color }}>
        <Icon size={10} />
        <span>{author.label}</span>
      </div>
      {hasToolCalls && (
        <div style={styles.toolCalls}>
          {msg.toolCalls!.map((tc) => (
            <div key={tc.id} style={styles.toolCallLine}>
              <Wrench size={10} /> <code>{tc.name}</code>
            </div>
          ))}
        </div>
      )}
      {hasText && <div style={styles.bubbleBody}>{text}</div>}
      {spoken && (
        <div style={styles.voiceHint} title="Lo que el compañero dijo por voz">
          <Volume2 size={10} /> {spoken}
        </div>
      )}
      {hasText && <EscalateButton messageContent={text} />}
    </div>
  );
}

const TOOL_PREVIEW_CHARS = 120;

function ToolBubble({ msg }: { msg: CompanionMessage }) {
  const [expanded, setExpanded] = useState(false);
  const content = msg.content || "";
  const oneLine = content.replace(/\s+/g, " ").trim();
  const isLong = oneLine.length > TOOL_PREVIEW_CHARS;
  const preview = isLong ? oneLine.slice(0, TOOL_PREVIEW_CHARS) + "…" : oneLine;
  return (
    <div style={{ ...styles.bubble, ...styles.toolBubble }}>
      <button
        style={styles.toolHeaderBtn}
        onClick={() => isLong && setExpanded((v) => !v)}
        disabled={!isLong}
        title={isLong ? (expanded ? "Colapsar" : "Expandir resultado") : undefined}
      >
        {isLong ? (expanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />) : <Wrench size={10} />}
        <span>{msg.toolName || "tool"}</span>
        {!expanded && <span style={styles.toolPreview}>{preview}</span>}
      </button>
      {expanded && <div style={styles.toolBody}>{content}</div>}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    position: "fixed",
    right: 16,
    bottom: 56,
    width: 420,
    maxWidth: "calc(100vw - 32px)",
    height: 540,
    maxHeight: "calc(100vh - 120px)",
    display: "flex",
    flexDirection: "column",
    zIndex: 40,
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 12px",
    borderBottom: "1px solid var(--color-border-default)",
  },
  iconBtn: {
    padding: "2px 6px",
    fontSize: "var(--font-size-xs)",
  },
  list: {
    flex: 1,
    overflowY: "auto",
    padding: 10,
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  empty: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    color: "var(--color-text-muted)",
    fontSize: "var(--font-size-xs)",
    padding: 20,
    textAlign: "center",
    justifyContent: "center",
  },
  bubble: {
    maxWidth: "100%",
    padding: "6px 10px",
    borderRadius: 6,
    fontSize: "var(--font-size-xs)",
    lineHeight: 1.4,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
  userBubble: {
    alignSelf: "flex-end",
    background: "var(--color-accent-soft, rgba(94, 214, 184, 0.18))",
    border: "1px solid var(--color-accent)",
    maxWidth: "85%",
  },
  bubbleAttachments: {
    display: "flex",
    flexWrap: "wrap",
    gap: 4,
    marginTop: 4,
  },
  assistantBubble: {
    alignSelf: "flex-start",
    background: "var(--color-bg-subtle)",
    border: "1px solid var(--color-border-subtle)",
    maxWidth: "92%",
  },
  gerenteBubble: {
    alignSelf: "flex-start",
    background: "var(--color-bg-subtle)",
    border: "1px solid var(--color-accent)",
    borderLeft: "3px solid var(--color-accent)",
    maxWidth: "92%",
  },
  systemBubble: {
    alignSelf: "flex-start",
    background: "transparent",
    border: "1px dashed var(--color-border-subtle)",
    maxWidth: "92%",
    opacity: 0.75,
  },
  bubbleAuthor: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    marginBottom: 4,
    fontSize: 10,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  toolBubble: {
    alignSelf: "flex-start",
    background: "transparent",
    border: "1px dashed var(--color-border-subtle)",
    fontSize: "var(--font-size-xs)",
    maxWidth: "92%",
    opacity: 0.85,
  },
  bubbleBody: {
    whiteSpace: "pre-wrap",
  },
  toolCalls: {
    marginBottom: 4,
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  toolCallLine: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    fontSize: "var(--font-size-xs)",
    color: "var(--color-text-muted)",
  },
  toolHeaderBtn: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    fontSize: "var(--font-size-xs)",
    color: "var(--color-text-muted)",
    background: "transparent",
    border: "none",
    padding: 0,
    cursor: "pointer",
    textAlign: "left",
    width: "100%",
  },
  toolPreview: {
    color: "var(--color-text-muted)",
    opacity: 0.75,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: 1,
    minWidth: 0,
  },
  toolBody: {
    fontFamily: "var(--font-mono, monospace)",
    fontSize: "var(--font-size-xs)",
    marginTop: 4,
    whiteSpace: "pre-wrap",
    maxHeight: 240,
    overflowY: "auto",
    padding: 4,
    background: "var(--color-bg-subtle)",
    borderRadius: 3,
  },
  voiceHint: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
    padding: "2px 6px",
    fontSize: "var(--font-size-xs)",
    color: "var(--color-text-muted)",
    fontStyle: "italic",
    opacity: 0.85,
  },
  thinkingRow: {
    display: "flex",
    gap: 4,
    padding: "4px 10px",
    alignSelf: "flex-start",
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: "50%",
    background: "var(--color-text-muted)",
    animation: "blink 1.4s infinite both",
  },
  inputRow: {
    display: "flex",
    gap: 6,
    padding: 8,
    borderTop: "1px solid var(--color-border-default)",
  },
  textarea: {
    flex: 1,
    resize: "none",
    minHeight: 36,
    maxHeight: 120,
    padding: 6,
    fontSize: "var(--font-size-sm)",
    fontFamily: "inherit",
    background: "var(--color-bg-subtle)",
    color: "var(--color-text)",
    border: "1px solid var(--color-border-default)",
    borderRadius: 4,
  },
  sendBtn: {
    padding: "4px 10px",
    display: "flex",
    alignItems: "center",
  },
  errorBar: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    padding: "4px 10px",
    fontSize: "var(--font-size-xs)",
    color: "var(--color-error)",
    borderBottom: "1px solid var(--color-border-default)",
  },
  meetingBar: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 10px",
    fontSize: "var(--font-size-xs)",
    color: "var(--color-accent)",
    borderBottom: "1px solid var(--color-border-default)",
    background: "var(--color-bg-subtle)",
  },
  miniBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 3,
    padding: "1px 6px",
    fontSize: "var(--font-size-xs)",
  },
  attachRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: 4,
    padding: "4px 10px",
    borderBottom: "1px solid var(--color-border-default)",
    background: "var(--color-bg-subtle)",
  },
  attachChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "2px 6px",
    fontSize: "var(--font-size-xs)",
    background: "var(--color-bg)",
    border: "1px solid var(--color-border-subtle)",
    borderRadius: 3,
    maxWidth: 180,
  },
  attachName: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    flex: 1,
  },
  attachRemove: {
    background: "transparent",
    border: "none",
    color: "var(--color-text-muted)",
    cursor: "pointer",
    padding: 0,
    fontSize: 14,
    lineHeight: 1,
  },
};
