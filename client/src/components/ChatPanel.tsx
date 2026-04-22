import { useState, useRef, useEffect } from "react";
import { useOfficeStore } from "../store";
import PermissionCard from "./PermissionCard";
import RpgMessageRenderer from "./RpgMessageRenderer";
import DiffView from "./DiffView";
import ToolOutput from "./ToolOutput";
import { FileToolCard } from "./FileToolCard";
import { panelStyle, insetBeigeLightStyle, msgUserStyle, msgAssistantStyle } from "../styles/themeStyles";
import AgentAvatar from "./AgentAvatar";
import type { ThemeId } from "../styles/themeStyles";
import "./rpg-chat.css";
import { VoiceToggleChat } from "./VoiceToggle";
import { PushToTalk } from "./PushToTalk";
import { Paperclip, Send, Loader, Plus, Check, Undo2, RefreshCw, X, Cpu, Square, CheckCircle2, XCircle, Circle, CircleDot, RotateCcw } from "lucide-react";

export function ChatPanel() {
  const directorConfig = useOfficeStore((s) => s.directorConfig);
  const directorName = directorConfig.displayName.toUpperCase();
  const directorTitle = directorConfig.title;
  const [input, setInput] = useState("");
  const [showSessions, setShowSessions] = useState(false);
  const [sessions, setSessions] = useState<Array<{id: string; title: string; lastModified: number; branch?: string}>>([]);
  const [showModelSelector, setShowModelSelector] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const projectPath = useOfficeStore((s) => s.projectPath);
  const theme = useOfficeStore((s) => s.theme) as ThemeId;
  const isDm = theme === "dark-minimal";

  // All state from the global store (managed by ws-client.ts)
  const messages = useOfficeStore((s) => s.chatMessages);
  const streaming = useOfficeStore((s) => s.cliStreaming);
  const tasks = useOfficeStore((s) => s.cliTasks);
  const promptSuggestions = useOfficeStore((s) => s.cliPromptSuggestions);
  const isCompacted = useOfficeStore((s) => s.cliIsCompacted);
  const availableModels = useOfficeStore((s) => s.cliAvailableModels);
  const currentModel = useOfficeStore((s) => s.cliCurrentModel);
  const checkpoints = useOfficeStore((s) => s.cliCheckpoints);

  const cliNeedsRestart = useOfficeStore((s) => s.cliNeedsRestart);

  const appendMsg = useOfficeStore((s) => s.appendChatMessage);
  const clearChat = useOfficeStore((s) => s.clearChat);
  const resetCliState = useOfficeStore((s) => s.resetCliState);
  const setCliPromptSuggestions = useOfficeStore((s) => s.setCliPromptSuggestions);
  const chatDraft = useOfficeStore((s) => s.chatDraft);
  const setChatDraft = useOfficeStore((s) => s.setChatDraft);
  const director = useOfficeStore((s) => s.directorConfig);
  const directorPhrase = useOfficeStore((s) => s.directorSpritePhrase);

  // Pick up draft from store (e.g., from "Analizar PR" button or voice input)
  // Appends to existing text instead of replacing, so pausing voice doesn't lose progress
  useEffect(() => {
    if (chatDraft) {
      setInput((prev) => prev ? prev + " " + chatDraft : chatDraft);
      setChatDraft(null);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [chatDraft]);

  // Message history cycling (Up/Down arrows)
  const [historyIdx, setHistoryIdx] = useState(-1);
  const userMessages = messages.filter((m) => m.role === "user").map((m) => m.content).reverse().slice(0, 10);

  // @-file picker state
  const [showFilePicker, setShowFilePicker] = useState(false);
  const [fileFilter, setFileFilter] = useState("");
  const [projectFiles, setProjectFiles] = useState<string[]>([]);
  const [selectedFileIdx, setSelectedFileIdx] = useState(0);
  const [attachedImages, setAttachedImages] = useState<Array<{ name: string; dataUrl: string; file: File }>>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handlePermissionDecision = async (
    requestId: string,
    decision: "allow" | "deny",
    toolName: string,
    allowAll: boolean
  ) => {
    try {
      await fetch(`/api/permit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, decision, toolName, allowAll }),
      });
    } catch (err) {
      console.error("Permission response failed:", err);
    }
  };

  const permitAllCli = async () => {
    try {
      await fetch(`/api/permit-all`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionKey: "cli" }),
      });
      // Remove permission messages from chat
      const filtered = messages.filter((m) => m.role !== "permission");
      useOfficeStore.setState({ chatMessages: filtered });
    } catch (err) {
      console.error("Permit-all failed:", err);
    }
  };

  // Fetch project files when @ picker is shown
  useEffect(() => {
    if (showFilePicker && projectFiles.length === 0) {
      fetch(`/api/files`)
        .then(r => r.json())
        .then(data => setProjectFiles(data.files || []))
        .catch(() => {});
    }
  }, [showFilePicker]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    inputRef.current?.focus();
  }, [messages.length, streaming]);

  const addImages = (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter(f => f.type.startsWith("image/"));
    for (const file of imageFiles) {
      const reader = new FileReader();
      reader.onload = () => {
        setAttachedImages(prev => [...prev, { name: file.name, dataUrl: reader.result as string, file }]);
      };
      reader.readAsDataURL(file);
    }
  };

  const sendMessage = async () => {
    if ((!input.trim() && attachedImages.length === 0) || streaming) return;
    const text = input.trim();
    setInput("");
    setHistoryIdx(-1);
    setCliPromptSuggestions([]);

    // Upload images first if any
    const imagePaths: string[] = [];
    if (attachedImages.length > 0) {
      for (const img of attachedImages) {
        try {
          const formData = new FormData();
          formData.append("image", img.file);
          const res = await fetch(`/api/cli/upload-image`, {
            method: "POST",
            body: formData,
          });
          const data = await res.json();
          if (data.path) imagePaths.push(data.path);
        } catch {}
      }
      setAttachedImages([]);
    }

    const displayText = imagePaths.length > 0
      ? `${text}\n[${imagePaths.length} imagen(es) adjunta(s)]`
      : text;
    appendMsg({ role: "user", content: displayText, timestamp: Date.now() });
    setTimeout(() => inputRef.current?.focus(), 0);

    await fetch(`/api/cli/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, images: imagePaths }),
    });
  };

  const handleNewChat = async () => {
    clearChat();
    resetCliState();
    setShowSessions(false);
    setShowModelSelector(false);
    await fetch(`/api/cli/stop`, { method: "POST" });
  };

  const loadSessions = async () => {
    try {
      const res = await fetch(`/api/sessions`);
      const data = await res.json();
      setSessions(data.sessions || []);
    } catch {}
  };

  const resumeSession = async (sessionId: string, title: string) => {
    await fetch(`/api/cli/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    setShowSessions(false);
    appendMsg({ role: "system", content: `Sesion resumida: ${title}`, timestamp: Date.now() });
  };

  const rewindToCheckpoint = async () => {
    const lastCheckpoint = checkpoints[checkpoints.length - 1];
    if (!lastCheckpoint) return;
    try {
      const res = await fetch(`/api/cli/rewind`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userMessageId: lastCheckpoint.userMessageId }),
      });
      const data = await res.json();
      if (data.ok) {
        appendMsg({ role: "system", content: "Archivos restaurados al checkpoint anterior", timestamp: Date.now() });
      }
    } catch (err) {
      console.error("Rewind failed:", err);
    }
  };

  const FALLBACK_MODELS = [
    { value: "claude-opus-4-6", displayName: "Claude Opus 4.6" },
    { value: "claude-sonnet-4-6", displayName: "Claude Sonnet 4.6" },
    { value: "claude-haiku-4-5-20251001", displayName: "Claude Haiku 4.5" },
  ];

  const loadModels = async () => {
    if (availableModels.length > 0) return;
    try {
      const res = await fetch(`/api/sdk/models`);
      const data = await res.json();
      if (data.models?.length > 0) {
        useOfficeStore.getState().setCliAvailableModels(data.models);
        return;
      }
    } catch {}
    // Fallback: SDK models not available yet (no active query), show known models
    useOfficeStore.getState().setCliAvailableModels(FALLBACK_MODELS);
  };

  const changeModel = async (model: string) => {
    try {
      await fetch(`/api/cli/model`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      });
      setShowModelSelector(false);
    } catch (err) {
      console.error("Model change failed:", err);
    }
  };

  const filteredFiles = projectFiles.filter(f => f.toLowerCase().includes(fileFilter));

  return (
    <div className="rpg-chat-container" style={{ background: "var(--color-bg-base)" }}>
      {/* Task checklist */}
      {tasks.length > 0 && (
        <div style={{ flexShrink: 0, padding: "4px 8px" }}>
          {tasks.map((task) => (
            <div key={task.id} style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 6,
              padding: "2px 0",
              fontSize: "var(--font-size-xs)",
              color: task.status === "completed" ? "var(--color-success)" : task.status === "failed" ? "var(--color-error)" : "var(--color-text-primary)",
              opacity: task.status === "completed" ? 0.7 : 1,
            }}>
              <span style={{ width: 14, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                {task.status === "completed" ? <CheckCircle2 size={12} /> : task.status === "failed" ? <XCircle size={12} /> : task.status === "in_progress" ? <CircleDot size={12} /> : <Circle size={12} />}
              </span>
              <span style={{ flex: 1 }}>
                {task.description}
                {task.lastTool && task.status === "in_progress" && (
                  <span style={{ color: "var(--color-text-muted)", marginLeft: 4 }}>({task.lastTool})</span>
                )}
              </span>
              {task.status === "in_progress" && (
                <button
                  onClick={async () => {
                    try {
                      await fetch(`/api/agents/cli/stop-task/${task.id}`, { method: "POST" });
                    } catch {}
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "var(--color-error)",
                    fontSize: "var(--font-size-xs)",
                    padding: "0 2px",
                    flexShrink: 0,
                  }}
                  title="Cancelar tarea"
                >
                  <X size={10} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Messages panel */}
      <div className={isDm ? "dm-panel" : "rpg-panel-brown"} style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", ...panelStyle(theme) }}>
        <div className="rpg-messages">
          {messages.length === 0 && (
            <div className="rpg-empty">
              <p className="rpg-empty-title">{directorName} — {directorTitle}</p>
              <p className="rpg-empty-sub">
                Escribe un mensaje para iniciar
              </p>
              <p className="rpg-empty-project">
                Conectado a <span>{projectPath?.split("/").pop()}</span>
              </p>
            </div>
          )}

          {messages.map((msg, i) => {
            // Check if there's a checkpoint after this user message
            const checkpoint = msg.role === "user"
              ? checkpoints.find((cp) => {
                  // Match checkpoint to the closest preceding user message by timestamp
                  const nextUserIdx = messages.findIndex((m, j) => j > i && m.role === "user");
                  const nextUserTs = nextUserIdx >= 0 ? messages[nextUserIdx].timestamp : Infinity;
                  return cp.timestamp >= msg.timestamp && cp.timestamp < nextUserTs;
                })
              : null;

            return (
            <div key={i}>
              {msg.role === "user" && (
                <div className={isDm ? "dm-msg dm-msg-user" : "rpg-msg-user"} style={isDm ? msgUserStyle(theme) : undefined}>
                  <span className={isDm ? "" : "rpg-role-label rpg-role-user"} style={{ fontSize: "var(--font-size-xs)", display: "block", marginBottom: 3, letterSpacing: 1, fontWeight: "bold", color: "var(--color-accent)" }}>TU</span>
                  {msg.content}
                </div>
              )}
              {msg.role === "assistant" && (
                <div className={isDm ? "dm-msg dm-msg-assistant" : "rpg-msg-assistant"} style={isDm ? msgAssistantStyle(theme) : undefined}>
                  <span className={isDm ? "" : "rpg-role-label rpg-role-assistant"} style={{ fontSize: "var(--font-size-xs)", display: "block", marginBottom: 3, letterSpacing: 1, fontWeight: "bold", color: "var(--color-success)" }}>{directorName}</span>
                  <RpgMessageRenderer content={msg.content.replace(/```sprite\s*\n.+?\n\s*```/g, '').replace(/```voice\s*\n[\s\S]*?\n\s*```/g, '').trim()} />
                </div>
              )}
              {msg.role === "tool" && (() => {
                const parts = msg.content.split("\n---\n");
                const toolLine = parts[0];
                const resultText = parts[1];

                let diffData: { summary: string; oldString: string; newString: string; filePath: string } | null = null;
                try {
                  const parsed = JSON.parse(toolLine);
                  if (parsed.oldString) diffData = parsed;
                } catch { /* not JSON */ }

                if (diffData) {
                  return (
                    <>
                      <DiffView data={diffData} />
                      {resultText && <ToolOutput content={resultText} />}
                    </>
                  );
                }

                // Write/Read tools — show FileToolCard with preview + editor button
                const isFileTool = msg.toolName === "Write" || msg.toolName === "Read" || msg.toolName === "Edit";
                if (isFileTool) {
                  const filePathMatch = toolLine.replace(msg.toolName || "", "").trim();
                  if (filePathMatch) {
                    return (
                      <FileToolCard
                        toolName={msg.toolName || ""}
                        filePath={filePathMatch}
                        content={resultText || undefined}
                      />
                    );
                  }
                }

                return (
                  <div className={isDm ? "dm-msg dm-msg-tool" : "rpg-msg-tool"}>
                    <span style={{ color: "var(--color-accent)", fontWeight: "bold" }}>{msg.toolName}</span>
                    {toolLine !== msg.toolName && (
                      <span style={{ marginLeft: 6, color: "var(--color-text-secondary)" }}>{toolLine.replace(msg.toolName || "", "").trim()}</span>
                    )}
                    {resultText && <ToolOutput content={resultText} />}
                  </div>
                );
              })()}
              {msg.role === "system" && (
                <div className={isDm ? "dm-msg dm-msg-system" : "rpg-msg-system"}>{msg.content}</div>
              )}
              {msg.role === "permission" && (() => {
                const data = JSON.parse(msg.content);
                return (
                  <PermissionCard
                    requestId={data.requestId}
                    toolName={data.toolName}
                    input={data.input}
                    onDecision={handlePermissionDecision}
                  />
                );
              })()}

              {/* Checkpoint marker — "Revert to here" */}
              {checkpoint && (
                <div style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "4px 12px",
                  margin: "4px 0",
                }}>
                  <div style={{ flex: 1, height: 1, background: "var(--color-border-subtle)" }} />
                  <button
                    onClick={async () => {
                      if (!confirm("Restaurar archivos a este punto? Los cambios posteriores se perderan.")) return;
                      try {
                        const res = await fetch(`/api/cli/rewind`, {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ userMessageId: checkpoint.userMessageId }),
                        });
                        const result = await res.json();
                        if (result.ok) {
                          appendMsg({ role: "system", content: "Archivos restaurados a este punto", timestamp: Date.now() });
                        }
                      } catch (err) {
                        console.error("Rewind failed:", err);
                      }
                    }}
                    style={{
                      background: "none",
                      border: "1px solid var(--color-border-default)",
                      borderRadius: 3,
                      cursor: "pointer",
                      fontSize: "var(--font-size-xs)",
                      color: "var(--color-warning)",
                      padding: "3px 8px",
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      whiteSpace: "nowrap",
                    }}
                    title="Restaurar archivos a este punto"
                  >
                    <Undo2 size={10} style={{ marginRight: 4 }} /> Volver aqui
                  </button>
                  <div style={{ flex: 1, height: 1, background: "var(--color-border-subtle)" }} />
                </div>
              )}
            </div>
            );
          })}

          {streaming && (
            <div className="rpg-streaming">
              <span className="rpg-streaming-dot" /> {directorConfig.displayName} esta escribiendo...
            </div>
          )}

          {isCompacted && (
            <div className={isDm ? "dm-msg dm-msg-system" : "rpg-msg-system"} style={{ opacity: 0.5, fontSize: "var(--font-size-xs)" }}>
              ↻ Contexto compactado
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Session picker */}
      {showSessions && (
        <div style={{
          maxHeight: 200,
          overflowY: "auto",
          padding: "4px 8px",
          borderBottom: "1px solid var(--color-border-subtle)",
          background: "var(--color-bg-subtle)",
        }}>
          <div style={{ fontSize: "var(--font-size-sm)", color: "var(--color-accent)", fontWeight: "bold", marginBottom: 4 }}>
            SESIONES ANTERIORES
          </div>
          {sessions.length === 0 ? (
            <div style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-primary)" }}>
              Sin sesiones guardadas
            </div>
          ) : sessions.map(s => (
            <button
              key={s.id}
              onClick={() => resumeSession(s.id, s.title)}
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                background: "none",
                border: "none",
                cursor: "pointer",
                padding: "4px 8px",
                fontSize: "var(--font-size-xs)",
                color: "var(--color-text-primary)",
                borderBottom: "1px solid var(--color-border-subtle)",
              }}
            >
              <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.title}</div>
              <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>
                {new Date(s.lastModified).toLocaleDateString()}{s.branch ? ` — ${s.branch}` : ""}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Prompt Suggestions */}
      {promptSuggestions.length > 0 && !streaming && (
        <div style={{
          flexShrink: 0,
          padding: "4px 8px",
          display: "flex",
          gap: 4,
          flexWrap: "wrap",
        }}>
          {promptSuggestions.slice(0, 3).map((suggestion, i) => (
            <button
              key={i}
              onClick={() => {
                setInput(suggestion);
                inputRef.current?.focus();
              }}
              style={{
                background: "none",
                border: "1px solid var(--color-border-default)",
                borderRadius: 4,
                cursor: "pointer",
                padding: "4px 8px",
                fontSize: "var(--font-size-xs)",
                color: "var(--color-text-primary)",
                maxWidth: "100%",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={suggestion}
            >
              {suggestion.length > 40 ? suggestion.slice(0, 40) + "..." : suggestion}
            </button>
          ))}
        </div>
      )}

      {/* Director strip — compact, between messages and input */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 10px",
        flexShrink: 0,
        borderTop: "1px solid var(--color-border-subtle)",
      }}>
        <AgentAvatar
          characterKey={director.characterKey}
          size="lg"
          animation={streaming ? "walk" : "idle"}
          direction={streaming ? "right" : "down"}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          {directorPhrase ? (
            <span style={{
              fontSize: "var(--font-size-xs)",
              color: "var(--color-text-secondary)",
              fontStyle: "italic",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              display: "block",
            }}>
              &ldquo;{directorPhrase}&rdquo;
            </span>
          ) : (
            <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)" }}>
              {director.displayName} — {director.title}
            </span>
          )}
        </div>
      </div>

      {/* Input area */}
      <div className="rpg-input-area" style={{ position: "relative", flexWrap: "wrap" }}>
        {/* Control buttons row */}
        <div className="chat-control-buttons" style={{ display: "flex", alignItems: "center", gap: 4 }}>
          {messages.length === 0 && (
            <button
              onClick={() => { setShowSessions(!showSessions); if (!showSessions) loadSessions(); }}
              className={isDm ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"}
              title="Sesiones anteriores"
            >
              <RotateCcw size={14} />
            </button>
          )}
          {messages.length > 0 && (
            <button onClick={handleNewChat} className={isDm ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"} title="Nueva conversacion">
              <Plus size={14} />
            </button>
          )}
          {messages.length > 0 && (
            <button onClick={permitAllCli} className={isDm ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"} title="Permitir todo" style={{ color: "var(--color-success)" }}>
              <Check size={14} />
            </button>
          )}
          {checkpoints.length > 0 && (
            <button
              onClick={() => {
                if (!confirm("Deshacer el ultimo cambio de archivos?")) return;
                rewindToCheckpoint();
              }}
              className={isDm ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"}
              title={`Deshacer ultimo cambio (${checkpoints.length} checkpoints)`}
              style={{ color: "var(--color-warning)", position: "relative" }}
            >
              <Undo2 size={14} />
              <span style={{
                position: "absolute",
                top: -2,
                right: -2,
                background: "var(--color-warning)",
                color: "var(--color-bg-base)",
                fontSize: 9,
                fontWeight: "bold",
                borderRadius: "50%",
                width: 12,
                height: 12,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}>
                {checkpoints.length}
              </span>
            </button>
          )}
          {cliNeedsRestart && (
            <button onClick={handleNewChat} className={isDm ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"} title="Config cambio — reiniciar sesion" style={{ color: "var(--color-warning)", fontWeight: "bold", animation: "rpg-pulse 1.5s infinite" }}>
              <RefreshCw size={14} />
            </button>
          )}
          <button
            onClick={() => { setShowModelSelector(!showModelSelector); if (!showModelSelector) loadModels(); }}
            className={isDm ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"}
            title="Cambiar modelo"
            style={{ color: "var(--color-info)" }}
          >
            <Cpu size={14} />
          </button>
        </div>

        {/* Model selector dropdown */}
        {showModelSelector && availableModels.length > 0 && (
          <div style={{
            position: "absolute",
            bottom: "100%",
            left: 0,
            right: 0,
            maxHeight: "150px",
            overflowY: "auto",
            zIndex: 10,
            padding: "4px",
            background: "var(--color-bg-element)",
            border: "1px solid var(--color-border-default)",
            borderRadius: "var(--radius-sm)",
          }}>
            <div style={{ fontSize: "var(--font-size-xs)", color: "var(--color-accent)", padding: "2px 4px", marginBottom: 2 }}>
              MODELO
            </div>
            {availableModels.map((m) => (
              <button
                key={m.value}
                onClick={() => changeModel(m.value)}
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  background: m.value === currentModel ? "var(--color-bg-element-hover)" : "none",
                  border: "none",
                  cursor: "pointer",
                  padding: "3px 6px",
                  fontSize: "var(--font-size-xs)",
                  color: "var(--color-text-primary)",
                }}
              >
                {m.displayName || m.value}
              </button>
            ))}
          </div>
        )}

        {/* @-file picker dropdown */}
        {showFilePicker && (
          <div style={{
            position: "absolute",
            bottom: "100%",
            left: 0,
            right: 0,
            maxHeight: "150px",
            overflowY: "auto",
            zIndex: 10,
            ...insetBeigeLightStyle(theme),
          }}>
            {filteredFiles.length === 0 && (
              <div style={{
                padding: "4px 8px",
                fontSize: "var(--font-size-xs)",
                color: "var(--color-text-muted)",
              }}>
                {projectFiles.length === 0 ? "Cargando archivos..." : "Sin resultados"}
              </div>
            )}
            {filteredFiles
              .slice(0, 10)
              .map((file, i) => (
                <div
                  key={file}
                  onClick={() => {
                    const lastAt = input.lastIndexOf("@");
                    setInput(input.slice(0, lastAt) + "@" + file + " ");
                    setShowFilePicker(false);
                    inputRef.current?.focus();
                  }}
                  style={{
                    padding: "4px 8px",
                    fontSize: "var(--font-size-xs)",
                    color: i === selectedFileIdx ? "var(--color-accent)" : "var(--color-text-primary)",
                    background: i === selectedFileIdx ? "var(--color-bg-element)" : "transparent",
                    cursor: "pointer",
                  }}
                >
                  {file}
                </div>
              ))}
          </div>
        )}

        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 0 }}>
          {/* Image previews */}
          {attachedImages.length > 0 && (
            <div style={{
              display: "flex",
              gap: 6,
              padding: "6px 10px",
              background: "rgba(0,0,0,0.15)",
              borderBottom: "1px solid rgba(255,255,255,0.06)",
              flexWrap: "wrap",
            }}>
              {attachedImages.map((img, i) => (
                <div key={i} style={{ position: "relative" }}>
                  <img
                    src={img.dataUrl}
                    alt={img.name}
                    style={{ height: 48, borderRadius: 3, border: "1px solid rgba(255,255,255,0.1)" }}
                  />
                  <button
                    onClick={() => setAttachedImages(prev => prev.filter((_, j) => j !== i))}
                    style={{
                      position: "absolute",
                      top: -4,
                      right: -4,
                      width: 16,
                      height: 16,
                      borderRadius: "50%",
                      background: "var(--color-error)",
                      color: "var(--color-text-primary)",
                      border: "none",
                      fontSize: "var(--font-size-xs)",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: 0,
                      lineHeight: 1,
                    }}
                  >
                    x
                  </button>
                </div>
              ))}
            </div>
          )}

          <div
            className={isDm ? "dm-input-wrapper" : "rpg-input-wrapper"}
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer.files.length > 0) addImages(e.dataTransfer.files);
            }}
          >
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => {
                const val = e.target.value;
                setInput(val);

                // Detect @ trigger
                const lastAt = val.lastIndexOf("@");
                if (lastAt >= 0 && (lastAt === 0 || val[lastAt - 1] === " ")) {
                  const filterText = val.slice(lastAt + 1);
                  if (!filterText.includes(" ")) {
                    setShowFilePicker(true);
                    setFileFilter(filterText.toLowerCase());
                    setSelectedFileIdx(0);
                    return;
                  }
                }
                setShowFilePicker(false);
              }}
              onPaste={(e) => {
                const items = e.clipboardData.items;
                const imageItems = Array.from(items).filter(i => i.type.startsWith("image/"));
                if (imageItems.length > 0) {
                  e.preventDefault();
                  const files = imageItems.map(i => i.getAsFile()).filter(Boolean) as File[];
                  addImages(files);
                }
              }}
              onKeyDown={(e) => {
                // File picker navigation
                if (showFilePicker) {
                  const filtered = projectFiles.filter(f => f.toLowerCase().includes(fileFilter));
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSelectedFileIdx(Math.min(selectedFileIdx + 1, filtered.length - 1));
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSelectedFileIdx(Math.max(selectedFileIdx - 1, 0));
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    if (filtered[selectedFileIdx]) {
                      const lastAt = input.lastIndexOf("@");
                      setInput(input.slice(0, lastAt) + "@" + filtered[selectedFileIdx] + " ");
                    }
                    setShowFilePicker(false);
                    return;
                  }
                  if (e.key === "Escape") {
                    setShowFilePicker(false);
                    return;
                  }
                }

                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
                // Shift+Enter = newline (default textarea behavior, no preventDefault)
                if (e.key === "ArrowUp" && !input.trim()) {
                  e.preventDefault();
                  const nextIdx = Math.min(historyIdx + 1, userMessages.length - 1);
                  setHistoryIdx(nextIdx);
                  if (userMessages[nextIdx]) setInput(userMessages[nextIdx]);
                }
                if (e.key === "ArrowDown" && historyIdx >= 0) {
                  e.preventDefault();
                  const nextIdx = historyIdx - 1;
                  setHistoryIdx(nextIdx);
                  setInput(nextIdx >= 0 ? userMessages[nextIdx] : "");
                }
              }}
              placeholder={streaming ? `${directorConfig.displayName} esta trabajando... (Shift+Enter para nueva linea)` : "Escribe un mensaje... (@ archivos, Shift+Enter nueva linea)"}
              rows={3}
              autoFocus
            />
          </div>
        </div>

        {/* Action buttons column */}
        <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "center" }}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            style={{ display: "none" }}
            onChange={(e) => { if (e.target.files) addImages(e.target.files); e.target.value = ""; }}
          />
          <VoiceToggleChat chatId="cli" />
          <PushToTalk className={isDm ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"} />
          <button
            onClick={() => fileInputRef.current?.click()}
            className={isDm ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"}
            title="Adjuntar imagen (o pega con Ctrl+V, o arrastra)"
          >
            <Paperclip size={14} />
          </button>
          {streaming ? (
            <button
              onClick={async () => { await fetch("/api/cli/abort", { method: "POST" }); }}
              className={isDm ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"}
              title="Detener respuesta"
              style={{ color: "var(--color-error)" }}
            >
              <Square size={14} />
            </button>
          ) : (
            <button onClick={sendMessage} disabled={!input.trim() && attachedImages.length === 0} className={isDm ? "dm-btn-primary" : "rpg-btn-brown"} style={{ fontSize: "var(--font-size-sm)", padding: "6px 10px" }}>
              <Send size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
