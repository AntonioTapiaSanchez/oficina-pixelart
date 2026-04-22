import { useState, useRef, useEffect } from "react";
import { useOfficeStore } from "../store";
import PermissionCard from "./PermissionCard";
import RpgMessageRenderer from "./RpgMessageRenderer";
import DiffView from "./DiffView";
import ToolOutput from "./ToolOutput";
import { FileToolCard } from "./FileToolCard";
import { WorkspaceLiveFeed } from "./WorkspaceLiveFeed";
import AgentAvatar from "./AgentAvatar";
import "./rpg-chat.css";
import { VoiceToggleChat } from "./VoiceToggle";
import { PushToTalk } from "./PushToTalk";
import { Check, Square, Undo2, RefreshCw, Cpu, Archive } from "lucide-react";

interface AgentTabProps {
  agentProcessId: string;
  agentType: string;
  agentName: string;
}

export function AgentTab({ agentProcessId, agentType, agentName }: AgentTabProps) {
  const [input, setInput] = useState("");
  const [showFiles, setShowFiles] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Read from store (messages are managed by ws-client.ts)
  const proc = useOfficeStore((s) => s.agentProcesses[agentProcessId]);
  const theme = useOfficeStore((s) => s.theme);
  const personalities = useOfficeStore((s) => s.personalities);
  const personality = personalities[agentType] || personalities[agentName];

  const messages = proc?.messages || [];
  const status = proc?.status || "starting";
  const streaming = status === "processing";
  const promptSuggestions = proc?.promptSuggestions || [];
  const isCompacted = proc?.isCompacted || false;
  const checkpoints = proc?.checkpoints || [];
  const needsRelaunch = proc?.needsRelaunch || false;
  const [showModelSelector, setShowModelSelector] = useState(false);
  const availableModels = proc?.availableModels || [];
  const currentModel = proc?.model || null;

  const isDark = theme === "dark-minimal";

  // Avatar phrase from real conversation (populated by WS sprite_phrase events)
  const spritePhrase = useOfficeStore(s => s.activePhrases[agentProcessId] || s.activePhrases[agentType]);

  // Message history cycling (Up/Down arrows)
  const [historyIdx, setHistoryIdx] = useState(-1);
  const userMessages = messages.filter((m) => m.role === "user").map((m) => m.content).reverse().slice(0, 10);

  // Auto-scroll: track both new messages and streaming content changes
  const lastMsgContent = messages[messages.length - 1]?.content;
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    inputRef.current?.focus();
  }, [messages.length, streaming, lastMsgContent]);

  const appendMsg = useOfficeStore((s) => s.appendAgentMessage);
  const updateStatus = useOfficeStore((s) => s.updateAgentProcessStatus);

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

  const sendResponse = async () => {
    if (!input.trim()) return;
    const text = input.trim();
    setInput("");
    setHistoryIdx(-1);
    setTimeout(() => inputRef.current?.focus(), 0);

    appendMsg(agentProcessId, { role: "user", content: text, timestamp: Date.now() });
    updateStatus(agentProcessId, "processing");

    await fetch(`/api/agents/${agentProcessId}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text }),
    });
  };

  const stopAgentProcess = async () => {
    await fetch(`/api/agents/${agentProcessId}/stop`, {
      method: "POST",
    });
  };

  const archiveAgentProcess = async () => {
    await fetch(`/api/agents/${agentProcessId}/archive`, {
      method: "POST",
    });
  };

  const permitAll = async () => {
    try {
      await fetch(`/api/permit-all`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionKey: agentProcessId, agentType }),
      });
    } catch (err) {
      console.error("Permit-all failed:", err);
    }
  };

  const stopTask = async (taskId: string) => {
    try {
      await fetch(`/api/agents/${agentProcessId}/stop-task/${taskId}`, {
        method: "POST",
      });
    } catch (err) {
      console.error("Stop task failed:", err);
    }
  };

  const rewindToCheckpoint = async () => {
    const lastCheckpoint = checkpoints[checkpoints.length - 1];
    if (!lastCheckpoint) return;
    try {
      const res = await fetch(`/api/agents/${agentProcessId}/rewind`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userMessageId: lastCheckpoint.userMessageId }),
      });
      const data = await res.json();
      if (data.ok) {
        appendMsg(agentProcessId, {
          role: "system",
          content: `Archivos restaurados al checkpoint anterior`,
          timestamp: Date.now(),
        });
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
    // Models may already be in store from WebSocket broadcast
    if (availableModels.length > 0) return;
    try {
      const res = await fetch(`/api/sdk/models?agentId=${agentProcessId}`);
      const data = await res.json();
      if (data.models?.length > 0) {
        useOfficeStore.getState().setAgentAvailableModels(agentProcessId, data.models);
        return;
      }
    } catch {}
    // Fallback if SDK hasn't provided models yet
    useOfficeStore.getState().setAgentAvailableModels(agentProcessId, FALLBACK_MODELS);
  };

  const changeModel = async (model: string) => {
    try {
      await fetch(`/api/agents/${agentProcessId}/model`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      });
      setShowModelSelector(false);
    } catch (err) {
      console.error("Model change failed:", err);
    }
  };

  const relaunchAgent = async () => {
    // Stop current session, then launch a new one with same prompt
    await fetch(`/api/agents/${agentProcessId}/stop`, { method: "POST" });
    appendMsg(agentProcessId, { role: "system", content: "Relanzando agente con configuracion actualizada...", timestamp: Date.now() });
    try {
      await fetch(`/api/agents/launch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentType, prompt: proc?.prompt || "" }),
      });
    } catch (err) {
      console.error("Relaunch failed:", err);
    }
  };

  return (
    <div className="rpg-chat-container" style={{ background: "var(--color-bg-base)" }}>
      {/* File changes panel */}
      {(() => {
        const filesModified = proc?.filesModified || [];
        const filesRead = proc?.filesRead || [];
        const hasFiles = filesModified.length > 0 || filesRead.length > 0;
        if (!hasFiles) return null;
        return (
          <div style={{ flexShrink: 0, padding: "0 6px" }}>
            <button
              onClick={() => setShowFiles(!showFiles)}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "var(--color-text-secondary)",
                fontSize: "var(--font-size-xs)",
                padding: "4px 8px",
                width: "100%",
                textAlign: "left",
              }}
            >
              {showFiles ? "▼" : "▶"} {filesModified.length} modificado(s), {filesRead.length} leido(s)
            </button>
            {showFiles && (
              <div style={{
                fontSize: "var(--font-size-xs)",
                padding: "4px 8px",
                maxHeight: "120px",
                overflowY: "auto",
                lineHeight: "1.8",
              }}>
                {filesModified.map((f, i) => (
                  <div key={`mod-${i}`} style={{ color: "var(--color-success)" }}>~ {f.split("/").slice(-2).join("/")}</div>
                ))}
                {filesRead.map((f, i) => (
                  <div key={`read-${i}`} style={{ color: "var(--color-text-muted)", opacity: 0.6 }}>○ {f.split("/").slice(-2).join("/")}</div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Task checklist */}
      {proc?.tasks && proc.tasks.length > 0 && (
        <div style={{ flexShrink: 0, padding: "4px 8px" }}>
          {proc.tasks.map((task) => (
            <div key={task.id} style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 6,
              padding: "2px 0",
              fontSize: "var(--font-size-xs)",
              color: task.status === "completed" ? "var(--color-success)" : task.status === "failed" ? "var(--color-error)" : "var(--color-text-secondary)",
              opacity: task.status === "completed" ? 0.7 : 1,
            }}>
              <span style={{ width: 14, flexShrink: 0, textAlign: "center" }}>
                {task.status === "completed" ? "\u2713" : task.status === "failed" ? "\u2717" : task.status === "in_progress" ? "\u25CF" : "\u25CB"}
              </span>
              <span style={{ flex: 1 }}>
                {task.description}
                {task.lastTool && task.status === "in_progress" && (
                  <span style={{ color: "var(--color-text-muted)", marginLeft: 4 }}>({task.lastTool})</span>
                )}
              </span>
              {task.status === "in_progress" && (
                <button
                  onClick={() => stopTask(task.id)}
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
                  ✗
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Messages panel — flex: 1 takes all available space, overflow hidden contains scroll */}
      <div className={isDark ? "dm-panel" : "rpg-panel-brown"} style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div className="rpg-messages">
          {messages.map((msg, i) => (
            <div key={i}>
              {msg.role === "user" && (
                <div className={isDark ? "dm-msg dm-msg-user" : "rpg-msg-user"}>
                  <span className="rpg-role-label rpg-role-user">TU</span>
                  {msg.content}
                </div>
              )}
              {msg.role === "assistant" && (
                <div className={isDark ? "dm-msg dm-msg-assistant" : "rpg-msg-assistant"}>
                  <span className="rpg-role-label rpg-role-assistant">{(personality?.displayName || agentName).toUpperCase()}</span>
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

                // Write/Read/Glob tools — show FileToolCard with preview + editor button
                const isFileTool = msg.toolName === "Write" || msg.toolName === "Read" || msg.toolName === "Edit";
                if (isFileTool) {
                  // Extract file path from toolLine: "Write path/to/file" or "Read path/to/file"
                  const filePathMatch = toolLine.replace(msg.toolName || "", "").trim();
                  if (filePathMatch) {
                    return (
                      <>
                        <FileToolCard
                          toolName={msg.toolName || ""}
                          filePath={filePathMatch}
                          content={resultText || undefined}
                        />
                      </>
                    );
                  }
                }

                return (
                  <div className={isDark ? "dm-msg dm-msg-tool" : "rpg-msg-tool"}>
                    <span style={{ color: "var(--color-accent)", fontWeight: "bold" }}>{msg.toolName}</span>
                    {toolLine !== msg.toolName && (
                      <span style={{ marginLeft: 4 }}>{toolLine.replace(msg.toolName || "", "").trim()}</span>
                    )}
                    {resultText && <ToolOutput content={resultText} />}
                  </div>
                );
              })()}
              {msg.role === "system" && (
                <div className={isDark ? "dm-msg dm-msg-system" : "rpg-msg-system"}>{msg.content}</div>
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
            </div>
          ))}

          {streaming && (
            <div className="rpg-streaming">
              <span className="rpg-streaming-dot" /> {personality?.displayName || agentName} esta trabajando...
            </div>
          )}

          {isCompacted && (
            <div className={isDark ? "dm-msg dm-msg-system" : "rpg-msg-system"} style={{ opacity: 0.5, fontSize: "var(--font-size-xs)" }}>
              ↻ Contexto compactado
            </div>
          )}

          {status === "starting" && messages.length === 0 && (
            <div className="rpg-streaming">
              <span className="rpg-streaming-dot" /> Iniciando {personality?.displayName || agentName}...
            </div>
          )}

          {status === "waiting_input" && !streaming && (
            <div className="rpg-waiting">
              <span className="rpg-waiting-dot">?</span> {personality?.displayName || agentName} necesita tu atencion
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* ─── Fixed bottom section ─── */}

      {/* Workspace Live Feed */}
      <WorkspaceLiveFeed agentId={agentProcessId} />

      {/* Prompt Suggestions */}
      {promptSuggestions.length > 0 && status !== "processing" && (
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
                border: "2px solid var(--color-border-subtle)",
                borderRadius: 4,
                cursor: "pointer",
                padding: "4px 8px",
                fontSize: "var(--font-size-xs)",
                color: "var(--color-text-secondary)",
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

      {/* Agent strip — between messages and input */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 10px",
        flexShrink: 0,
        borderTop: "1px solid var(--color-border-subtle)",
      }}>
        <AgentAvatar
          characterKey={personality?.characterKey || "neomatrix"}
          size="lg"
          state={status === 'processing' ? 'working' : status === 'waiting_input' ? 'waiting_input' : status === 'done' ? 'done' : status === 'error' ? 'failed' : undefined}
          animation={status === 'processing' ? 'walk' : 'idle'}
        />
        <VoiceToggleChat chatId={agentProcessId} />
        <div style={{ flex: 1, minWidth: 0 }}>
          {spritePhrase ? (
            <span style={{
              fontSize: "var(--font-size-xs)",
              color: "var(--color-text-secondary)",
              fontStyle: "italic",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              display: "block",
            }}>
              &ldquo;{spritePhrase}&rdquo;
            </span>
          ) : (
            <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)" }}>
              {personality?.displayName || agentName} — {personality?.title || "Agente"}
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 4, flexShrink: 0, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ color: statusColor(status), fontSize: "var(--font-size-xs)" }}>
            {statusDot(status)} {statusLabel(status)}
          </span>
        </div>
      </div>

      {/* Tools/cost indicator */}
      {(status === "processing" || status === "starting") && (proc?.toolsUsed?.length || (proc?.currentCost ?? 0) > 0) && (
        <div style={{
          display: "flex",
          gap: "12px",
          padding: "2px 10px",
          fontSize: "var(--font-size-xs)",
          color: "var(--color-text-muted)",
          flexShrink: 0,
        }}>
          {proc?.toolsUsed && proc.toolsUsed.length > 0 && (
            <span>Tools: {proc.toolsUsed.slice(-3).join(", ")}</span>
          )}
          {(proc?.currentCost ?? 0) > 0 && (
            <span>${proc!.currentCost.toFixed(4)}</span>
          )}
        </div>
      )}

      {/* Input area — fixed at bottom */}
      <div className="rpg-input-area" style={{ flexShrink: 0, position: "relative" }}>
        {status !== "done" && status !== "error" && status !== "archived" && (
          <button onClick={permitAll} className={isDark ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"} title="Permitir todo" style={{ color: "var(--color-success)" }}>
            <Check size={14} />
          </button>
        )}
        {status !== "done" && status !== "error" && status !== "archived" && (
          <button onClick={stopAgentProcess} className={isDark ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"} title="Detener agente">
            <Square size={14} />
          </button>
        )}
        {status === "waiting_input" && (
          <button onClick={archiveAgentProcess} className={isDark ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"} title="Mantener respuesta" style={{ color: "var(--color-info)" }}>
            <Archive size={14} />
          </button>
        )}
        {checkpoints.length > 0 && (
          <button onClick={rewindToCheckpoint} className={isDark ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"} title="Deshacer" style={{ color: "var(--color-warning)" }}>
            <Undo2 size={14} />
          </button>
        )}
        {needsRelaunch && (
          <button onClick={relaunchAgent} className={isDark ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"} title="Relanzar" style={{ color: "var(--color-warning)" }}>
            <RefreshCw size={14} />
          </button>
        )}
        <button
          onClick={() => { setShowModelSelector(!showModelSelector); if (!showModelSelector) loadModels(); }}
          className={isDark ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"}
          style={{ color: "var(--color-info)" }}
          title="Cambiar modelo"
        >
          <Cpu size={14} />
        </button>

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

        <div className={isDark ? "dm-input-wrapper" : "rpg-input-wrapper"} style={{ flex: 1 }}>
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendResponse();
              }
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
            disabled={status === "archived" || status === "done" || status === "error"}
            placeholder={
              status === "archived"
                ? "Agente archivado — solo lectura"
                : streaming
                ? "Agente trabajando... (puedes escribir)"
                : status === "waiting_input"
                ? "Responde al agente..."
                : status === "done" || status === "error"
                ? "Agente finalizado"
                : "Escribe para continuar..."
            }
            rows={2}
          />
        </div>
        <PushToTalk
          className={isDark ? "dm-btn dm-btn-sm" : "rpg-btn-square-brown"}
          onTranscript={(text) => {
            setInput((prev) => prev ? prev + " " + text : text);
            inputRef.current?.focus();
          }}
        />
        <button
          onClick={sendResponse}
          disabled={!input.trim() || streaming}
          className={isDark ? "dm-btn-primary" : "rpg-btn-brown"}
          style={{ fontSize: "var(--font-size-sm)", padding: "6px 10px" }}
        >
          {streaming ? "..." : "ENVIAR"}
        </button>
      </div>
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────

function statusColor(s: string): string {
  switch (s) {
    case "starting": return "var(--color-text-muted)";
    case "processing": return "var(--color-info)";
    case "waiting_input": return "var(--color-accent)";
    case "archived": return "var(--color-text-secondary)";
    case "done": return "var(--color-success)";
    case "error": return "var(--color-error)";
    default: return "var(--color-text-muted)";
  }
}

function statusDot(s: string): string {
  switch (s) {
    case "starting": return "◑";
    case "processing": return "●";
    case "waiting_input": return "?";
    case "archived": return "◆";
    case "done": return "✓";
    case "error": return "✗";
    default: return "○";
  }
}

function statusLabel(s: string): string {
  switch (s) {
    case "starting": return "Iniciando";
    case "processing": return "Trabajando";
    case "waiting_input": return "Esperando respuesta";
    case "done": return "Completado";
    case "error": return "Error";
    default: return s;
  }
}
