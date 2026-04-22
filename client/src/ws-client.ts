import type { WSEvent } from "@oficina/shared";
import { SERVER_PORT, getAgentPhrase } from "@oficina/shared";
import { useOfficeStore } from "./store";

let ws: WebSocket | null = null;
let reconnectDelay = 1000;
const MAX_DELAY = 30000;

// Callbacks for UI-level events (e.g., opening a tab)
type AgentTabCallback = (agentId: string, agentType: string, prompt: string) => void;
let onAgentLaunched: AgentTabCallback | null = null;

export function setOnAgentLaunched(cb: AgentTabCallback | null): void {
  onAgentLaunched = cb;
}

const pendingVoiceMetas = new Map<string, {
  agentId: string;
  chatId: string;
  text: string;
  duration: number;
  priority: string;
}>();

function handleAudioFrame(buffer: ArrayBuffer): void {
  const firstKey = pendingVoiceMetas.keys().next().value;
  if (!firstKey) return;
  const meta = pendingVoiceMetas.get(firstKey)!;
  pendingVoiceMetas.delete(firstKey);
  const store = useOfficeStore.getState();
  store.enqueueVoice({
    agentId: meta.agentId,
    chatId: meta.chatId,
    text: meta.text,
    audio: buffer,
    duration: meta.duration,
    priority: meta.priority as any,
  });
}

export function sendAudioChunk(data: ArrayBuffer): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(data);
  }
}

export function sendVoiceEnd(targetChat: string): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "voice:audio-end", targetChat }));
  }
}

export function sendVoiceSkip(agentId: string): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "voice:speech-skip", agentId }));
  }
}

export function sendVoiceConfigUpdate(config: any): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "voice:config-update", config }));
  }
}

export function sendVoiceEnable(enabled: boolean): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: enabled ? "voice:enable" : "voice:disable" }));
  }
}

export function connectWS(projectPath?: string): void {
  // Close previous connection to prevent duplicate event streams
  if (ws) {
    try { ws.onclose = null; ws.close(); } catch { /* ignore */ }
    ws = null;
  }
  const params = projectPath ? `?project=${encodeURIComponent(projectPath)}` : "";
  const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const wsHost = isLocal ? `localhost:${SERVER_PORT}` : window.location.host;
  const url = `${wsProtocol}//${wsHost}/ws${params}`;
  ws = new WebSocket(url);
  (window as any).__oficina_ws = ws;

  ws.onopen = () => {
    console.log("[ws] connected");
    reconnectDelay = 1000;

    // Remote connections: send auth token
    if (!isLocal) {
      const token = useOfficeStore.getState().sessionToken;
      if (token) {
        ws!.send(JSON.stringify({ type: "auth", token }));
      }
    }

    // Restore asana data and activity log from server cache
    fetch("/api/asana/data").then(r => r.json()).then(({ data }) => {
      if (data) useOfficeStore.getState().setAsanaData(data);
    }).catch(() => {});
    fetch("/api/activity").then(r => r.json()).then(({ events }) => {
      if (events?.length) useOfficeStore.getState().setActivityLog(events);
    }).catch(() => {});
  };

  ws.onmessage = async (event) => {
    if (event.data instanceof Blob || event.data instanceof ArrayBuffer) {
      const handleBinary = async (data: Blob | ArrayBuffer) => {
        const buffer = data instanceof Blob ? await data.arrayBuffer() : data;
        handleAudioFrame(buffer);
      };
      handleBinary(event.data);
      return;
    }
    const data = JSON.parse(event.data as string);
    const store = useOfficeStore.getState();

    // Handle auth events
    if (data.type === "auth:revoked" || data.type === "auth:expired") {
      store.clearSession();
      return;
    }
    if (data.type === "auth:ok") {
      return; // Acknowledgment, no action needed
    }
    if (data.type === "remote:session_alert") {
      useOfficeStore.setState({ remoteSessionAlert: data.message || "Sesiones remotas activas" });
      return;
    }

    switch (data.type) {
      // ─── Session restore (reconnect after reload/network drop) ───
      case "session:restore": {
        const snapshot = data.snapshot;
        if (!snapshot) break;

        // Restore CLI chat messages
        if (snapshot.cli?.events?.length > 0 && store.chatMessages.length === 0) {
          for (const evt of snapshot.cli.events) {
            switch (evt.type) {
              case "cli:user_message":
                store.appendChatMessage({ role: "user", content: evt.text as string, timestamp: Date.now() });
                break;
              case "cli:assistant_full":
                store.appendChatMessage({ role: "assistant", content: evt.text as string, timestamp: Date.now() });
                break;
              case "cli:tool_use":
                store.appendChatMessage({
                  role: "tool",
                  content: evt.toolSummary ? `${evt.toolName} ${evt.toolSummary}` : (evt.toolName as string),
                  toolName: evt.toolName as string,
                  timestamp: Date.now(),
                });
                break;
              case "cli:result":
                if (evt.cost) {
                  store.appendChatMessage({
                    role: "system",
                    content: `Completado (${(((evt.duration as number) || 0) / 1000).toFixed(1)}s, $${((evt.cost as number) || 0).toFixed(4)})`,
                    timestamp: Date.now(),
                  });
                }
                break;
              case "cli:init":
                store.appendChatMessage({ role: "system", content: `Claude Code conectado (${evt.model})`, timestamp: Date.now() });
                break;
              case "cli:compact":
                store.appendChatMessage({ role: "system", content: "Contexto compactado", timestamp: Date.now() });
                break;
            }
          }
          // Mark CLI as streaming if still processing
          if (snapshot.cli.status === "processing") {
            store.setCliStreaming(true);
          }
        }

        // Restore agent processes
        if (snapshot.agents && Object.keys(store.agentProcesses).length === 0) {
          for (const [agentId, agentData] of Object.entries(snapshot.agents as Record<string, any>)) {
            // Create the agent process entry
            store.addAgentProcess(agentId, agentData.agentType, agentData.prompt);
            // Open tab for active agents
            if (agentData.status !== "done" && agentData.status !== "error") {
              onAgentLaunched?.(agentId, agentData.agentType, agentData.prompt);
            }

            // Replay events to populate messages
            for (const evt of (agentData.events || [])) {
              switch (evt.type) {
                case "agent-tab:assistant_full":
                  store.appendAgentMessage(agentId, { role: "assistant", content: evt.text, timestamp: Date.now() });
                  break;
                case "agent-tab:tool_use":
                  store.appendAgentMessage(agentId, {
                    role: "tool",
                    content: evt.toolSummary ? `${evt.toolName} ${evt.toolSummary}` : evt.toolName,
                    toolName: evt.toolName,
                    timestamp: Date.now(),
                  });
                  break;
                case "agent-tab:result":
                  if (evt.isError) {
                    store.appendAgentMessage(agentId, { role: "system", content: `Error: ${(evt.result || "").slice(0, 200)}`, timestamp: Date.now() });
                  } else if (evt.cost) {
                    store.appendAgentMessage(agentId, {
                      role: "system",
                      content: `Completado (${((evt.duration || 0) / 1000).toFixed(1)}s, $${(evt.cost || 0).toFixed(4)})`,
                      timestamp: Date.now(),
                    });
                  }
                  break;
                case "agent-tab:init":
                  store.appendAgentMessage(agentId, { role: "system", content: `Conectado (${evt.model})`, timestamp: Date.now() });
                  break;
              }
            }

            // Set final status
            store.updateAgentProcessStatus(agentId, agentData.status || "done");
          }
        }

        // Restore terminals — fetch active list from server
        try {
          const termRes = await fetch("/api/terminal/list");
          const serverTerminals: Array<{ id: string; name: string; createdBy: string }> = await termRes.json();
          const currentTerminals = store.terminals;
          for (const t of serverTerminals) {
            if (!currentTerminals[t.id]) {
              store.addTerminalTab({ id: t.id, name: t.name, createdBy: t.createdBy, alive: true });
            }
          }
        } catch { /* terminal list not critical */ }

        console.log("[ws] Session restored from server");
        break;
      }

      // ─── Existing global events ───────────────────────
      case "agent:state-change": {
        const stateData = data as WSEvent & { type: "agent:state-change" };
        console.log(`[ws] agent:state-change → ${stateData.agentId} = ${stateData.state}`, "agents:", Object.keys(store.agents));
        store.updateAgentState(stateData.agentId, stateData.state);

        // Also update process tabs: when permission is resolved (working), restore process status
        if (stateData.state === "working") {
          for (const proc of Object.values(store.agentProcesses)) {
            if (proc.agentType === stateData.agentId && proc.status === "waiting_input") {
              store.updateAgentProcessStatus(proc.id, "processing");
            }
          }
        }
        break;
      }
      case "agent:progress":
        store.updateAgentProgress(data.agentId, (data as WSEvent & { type: "agent:progress" }).progress);
        break;
      case "agent:discovered":
        store.addAgent((data as WSEvent & { type: "agent:discovered" }).agent);
        break;
      case "agent:updated": {
        // Agent .md file was modified — notify active sessions
        if (data.hasActiveSession) {
          // Find active processes for this agent type and add a system message
          for (const proc of Object.values(store.agentProcesses)) {
            if (proc.agentType === data.agentId && proc.status !== "done" && proc.status !== "error") {
              store.appendAgentMessage(proc.id, {
                role: "system",
                content: `⚡ El agente "${data.agentName}" fue actualizado. Los cambios aplicaran al relanzar.`,
                timestamp: Date.now(),
              });
              // Mark process as needing relaunch
              useOfficeStore.setState((state) => ({
                agentProcesses: {
                  ...state.agentProcesses,
                  [proc.id]: { ...state.agentProcesses[proc.id], needsRelaunch: true },
                },
              }));
            }
          }
        }
        // Also notify in main chat
        store.appendChatMessage({
          role: "system",
          content: data.hasActiveSession
            ? `Agente "${data.agentName}" actualizado — sesion activa necesita relanzar`
            : `Agente "${data.agentName}" actualizado`,
          timestamp: Date.now(),
        });
        break;
      }
      case "activity":
        store.addActivity(data as WSEvent & { type: "activity" });
        break;

      // ─── Agent-tab events (centralized) ───────────────
      case "agent-tab:launched":
        store.addAgentProcess(data.agentId, data.agentType, data.prompt);
        onAgentLaunched?.(data.agentId, data.agentType, data.prompt);
        break;

      case "agent-tab:init":
        store.updateAgentProcessStatus(data.agentId, "processing");
        store.appendAgentMessage(data.agentId, {
          role: "system",
          content: `Conectado (${data.model})`,
          timestamp: Date.now(),
        });
        break;

      case "agent-tab:assistant":
        store.updateAgentProcessStatus(data.agentId, "processing");
        store.appendToLastAssistantMessage(data.agentId, data.text);
        break;

      case "agent-tab:assistant_full": {
        // Full assistant text fallback — replace streamed content with complete text
        // This ensures text is visible even if streaming deltas were missed
        store.updateAgentProcessStatus(data.agentId, "processing");
        const proc1 = store.agentProcesses[data.agentId];
        if (proc1) {
          const msgs = proc1.messages;
          const last = msgs[msgs.length - 1];
          if (last?.role === "assistant") {
            // Replace last assistant message with the full text
            store.replaceLastAssistantMessage(data.agentId, data.text);
          } else {
            // No assistant message yet (streaming didn't work) — add it
            store.appendAgentMessage(data.agentId, {
              role: "assistant",
              content: data.text,
              timestamp: Date.now(),
            });
          }
        }
        // Capture asana-pm agent responses as the latest Asana report
        // agentId is a session ID like "asana-pm-1234567", so use startsWith
        if (data.agentId.startsWith("asana-pm") && data.text) {
          store.setAsanaReport(data.text);
        }
        break;
      }

      case "agent-tab:tool_use": {
        const msgContent = data.oldString
          ? JSON.stringify({ summary: `${data.toolName} ${data.toolSummary || ""}`, oldString: data.oldString, newString: data.newString, filePath: data.filePath })
          : data.toolSummary ? `${data.toolName} ${data.toolSummary}` : data.toolName;
        store.appendAgentMessage(data.agentId, {
          role: "tool",
          content: msgContent,
          toolName: data.toolName,
          timestamp: Date.now(),
        });
        // Track unique tool usage
        const toolProc = store.agentProcesses[data.agentId];
        if (toolProc && !toolProc.toolsUsed.includes(data.toolName)) {
          useOfficeStore.setState((state) => ({
            agentProcesses: {
              ...state.agentProcesses,
              [data.agentId]: {
                ...state.agentProcesses[data.agentId],
                toolsUsed: [...(state.agentProcesses[data.agentId]?.toolsUsed || []), data.toolName],
              },
            },
          }));
        }
        // Track file modifications and reads
        if (data.filePath && toolProc) {
          const isWrite = data.toolName === "Write" || data.toolName === "Edit";
          const isRead = data.toolName === "Read";
          if (isWrite || isRead) {
            const field = isWrite ? "filesModified" : "filesRead";
            if (!toolProc[field].includes(data.filePath)) {
              useOfficeStore.setState((state) => ({
                agentProcesses: {
                  ...state.agentProcesses,
                  [data.agentId]: {
                    ...state.agentProcesses[data.agentId],
                    [field]: [...(state.agentProcesses[data.agentId]?.[field] || []), data.filePath],
                  },
                },
              }));
            }
          }
        }
        break;
      }

      case "agent-tab:tool_result": {
        // Append result to the last tool message for this agent
        const trProc = store.agentProcesses[data.agentId];
        if (trProc) {
          const trMsgs = trProc.messages;
          const revIdx = [...trMsgs].reverse().findIndex((m) => m.role === "tool");
          if (revIdx >= 0) {
            const lastToolIdx = trMsgs.length - 1 - revIdx;
            const updatedContent = trMsgs[lastToolIdx].content + "\n---\n" + data.result;
            useOfficeStore.setState((state) => {
              const p = state.agentProcesses[data.agentId];
              if (!p) return state;
              const newMsgs = [...p.messages];
              newMsgs[lastToolIdx] = { ...newMsgs[lastToolIdx], content: updatedContent };
              return {
                agentProcesses: {
                  ...state.agentProcesses,
                  [data.agentId]: { ...p, messages: newMsgs },
                },
              };
            });
          }
        }
        break;
      }

      case "agent-tab:user_message":
        // User message already added by AgentTab.sendResponse — skip to avoid duplication
        break;

      case "agent-tab:result": {
        // Track running cost
        if (data.cost) {
          useOfficeStore.setState((state) => ({
            agentProcesses: {
              ...state.agentProcesses,
              [data.agentId]: {
                ...state.agentProcesses[data.agentId],
                currentCost: data.cost,
              },
            },
          }));
        }
        if (data.waitingInput) {
          // Only add result text if it wasn't already streamed via agent-tab:assistant
          const proc0 = store.agentProcesses[data.agentId];
          const msgs = proc0?.messages || [];
          const lastAssistant = [...msgs].reverse().find((m) => m.role === "assistant");
          const alreadyStreamed = lastAssistant && data.result && lastAssistant.content.trim() === data.result.trim();

          if (data.result && !alreadyStreamed) {
            store.appendAgentMessage(data.agentId, {
              role: "assistant",
              content: data.result,
              timestamp: Date.now(),
            });
          }
          store.updateAgentProcessStatus(data.agentId, "waiting_input");
          // Agent.state update comes from server via agent:state-change broadcast
          const proc = store.agentProcesses[data.agentId];
          if (proc) {
            store.appendAgentMessage(data.agentId, {
              role: "system",
              content: getAgentPhrase(proc.agentType, "waiting_input"),
              timestamp: Date.now(),
            });
          }
        } else {
          store.updateAgentProcessStatus(data.agentId, data.isError ? "error" : "done");
          store.appendAgentMessage(data.agentId, {
            role: "system",
            content: data.isError
              ? `Error: ${(data.result || "").slice(0, 200)}`
              : `Completado (${((data.duration || 0) / 1000).toFixed(1)}s${data.cost ? `, $${data.cost.toFixed(4)}` : ""})`,
            timestamp: Date.now(),
          });
        }
        break;
      }

      case "agent-tab:exit":
        if (data.status !== "waiting_input") {
          store.updateAgentProcessStatus(data.agentId, data.status || "done");
        }
        break;

      case "agent-tab:archived":
        store.updateAgentProcessStatus(data.agentId, "archived");
        store.appendAgentMessage(data.agentId, {
          role: "system",
          content: "Proceso archivado — puedes revisar los resultados. El agente ya no está activo.",
          timestamp: Date.now(),
        });
        break;

      case "agent-tab:auto_closed":
        // Auto-close: user didn't interact or archive — remove tab entirely
        store.removeAgentProcess(data.agentId);
        // If user was viewing this tab, switch to chat
        if (store.activeTab === data.agentId) {
          store.setActiveTab("chat");
        }
        break;

      case "agent-tab:rate_limit": {
        store.appendAgentMessage(data.agentId, {
          role: "system",
          content: `Rate limit — esperando ${Math.ceil((data.retryAfter || 30000) / 1000)}s...`,
          timestamp: Date.now(),
        });
        break;
      }

      case "agent-tab:permission_request": {
        // Update process status so tabs/badges show "needs attention"
        store.updateAgentProcessStatus(data.agentId, "waiting_input");
        store.appendAgentMessage(data.agentId, {
          role: "permission",
          content: JSON.stringify({
            requestId: data.requestId,
            toolName: data.toolName,
            input: data.input,
          }),
          timestamp: Date.now(),
        });
        break;
      }

      case "agent-tab:permission_timeout": {
        // Restore to processing after timeout
        store.updateAgentProcessStatus(data.agentId, "processing");
        break;
      }

      case "agent-tab:task_started": {
        useOfficeStore.setState((state) => {
          const proc = state.agentProcesses[data.agentId];
          if (!proc) return state;
          const tasks = [...proc.tasks, { id: data.taskId, description: data.description, status: "in_progress" as const }];
          return {
            agentProcesses: { ...state.agentProcesses, [data.agentId]: { ...proc, tasks } },
          };
        });
        break;
      }

      case "agent-tab:task_progress": {
        useOfficeStore.setState((state) => {
          const proc = state.agentProcesses[data.agentId];
          if (!proc) return state;
          const tasks = proc.tasks.map(t =>
            t.id === data.taskId
              ? { ...t, description: data.description, lastTool: data.lastTool, summary: data.summary }
              : t
          );
          return {
            agentProcesses: { ...state.agentProcesses, [data.agentId]: { ...proc, tasks } },
          };
        });
        break;
      }

      case "agent-tab:task_done": {
        useOfficeStore.setState((state) => {
          const proc = state.agentProcesses[data.agentId];
          if (!proc) return state;
          const tasks = proc.tasks.map(t =>
            t.id === data.taskId
              ? { ...t, status: data.status === "completed" ? "completed" as const : "failed" as const, summary: data.summary }
              : t
          );
          return {
            agentProcesses: { ...state.agentProcesses, [data.agentId]: { ...proc, tasks } },
          };
        });
        break;
      }

      case "agent-tab:permit-all": {
        // Remove all permission messages from this agent's chat
        const proc = store.agentProcesses[data.agentId];
        if (proc) {
          const filtered = proc.messages.filter((m) => m.role !== "permission");
          // Update messages directly via store
          useOfficeStore.setState((state) => ({
            agentProcesses: {
              ...state.agentProcesses,
              [data.agentId]: { ...state.agentProcesses[data.agentId], messages: filtered, status: "processing" },
            },
          }));
        }
        break;
      }

      case "agent-tab:prompt_suggestion": {
        store.setAgentPromptSuggestions(data.agentId, data.suggestions || []);
        break;
      }

      case "agent-tab:tool_summary": {
        store.appendAgentMessage(data.agentId, {
          role: "system",
          content: `Resumen: ${data.summary}`,
          timestamp: Date.now(),
        });
        break;
      }

      case "agent-tab:compact": {
        store.markAgentCompacted(data.agentId);
        store.appendAgentMessage(data.agentId, {
          role: "system",
          content: "Contexto compactado — el agente sigue trabajando con resumen",
          timestamp: Date.now(),
        });
        break;
      }

      case "agent-tab:sprite_phrase": {
        const spriteStore = useOfficeStore.getState();
        useOfficeStore.setState({
          activePhrases: { ...spriteStore.activePhrases, [data.agentId]: data.phrase }
        });
        break;
      }

      case "agent-tab:hook_event": {
        // Show hook events as subtle system messages
        if (data.hookEvent === "hook_started") {
          store.appendAgentMessage(data.agentId, {
            role: "system",
            content: `Hook: ${data.hookName || "ejecutando"}...`,
            timestamp: Date.now(),
          });
        }
        break;
      }

      case "agent-tab:files_persisted": {
        // Store checkpoint for potential rewind
        if (data.userMessageId) {
          store.addAgentCheckpoint(data.agentId, {
            userMessageId: data.userMessageId,
            timestamp: Date.now(),
            files: data.files || [],
          });
        }
        break;
      }

      case "agent-tab:model_changed": {
        store.setAgentModel(data.agentId, data.model);
        store.appendAgentMessage(data.agentId, {
          role: "system",
          content: `Modelo cambiado a ${data.model}`,
          timestamp: Date.now(),
        });
        break;
      }

      case "agent-tab:models_available": {
        store.setAgentAvailableModels(data.agentId, data.models || []);
        break;
      }

      // ─── CLI events (centralized here for reliable reconnection) ───
      case "cli:init":
        store.appendChatMessage({ role: "system", content: `Claude Code conectado (${data.model})`, timestamp: Date.now() });
        break;

      case "cli:assistant":
        store.setCliStreaming(true);
        store.appendToLastChatAssistant(data.text);
        break;

      case "cli:tool_use": {
        const toolContent = data.oldString
          ? JSON.stringify({ summary: `${data.toolName} ${data.toolSummary || ""}`, oldString: data.oldString, newString: data.newString, filePath: data.filePath })
          : data.toolSummary ? `${data.toolName} ${data.toolSummary}` : data.toolName;
        store.appendChatMessage({ role: "tool", content: toolContent, toolName: data.toolName, timestamp: Date.now() });
        break;
      }

      case "cli:tool_result": {
        const chatMsgs = store.chatMessages;
        const trRevIdx = [...chatMsgs].reverse().findIndex((m) => m.role === "tool");
        if (trRevIdx >= 0) {
          const lastToolIdx = chatMsgs.length - 1 - trRevIdx;
          const updatedContent = chatMsgs[lastToolIdx].content + "\n---\n" + data.result;
          const newMsgs = [...chatMsgs];
          newMsgs[lastToolIdx] = { ...newMsgs[lastToolIdx], content: updatedContent };
          useOfficeStore.setState({ chatMessages: newMsgs });
        }
        break;
      }

      case "cli:result":
        store.setCliStreaming(false);
        if (data.cost) {
          store.appendChatMessage({
            role: "system",
            content: `Completado (${(data.duration / 1000).toFixed(1)}s, $${data.cost.toFixed(4)})`,
            timestamp: Date.now(),
          });
        }
        break;

      case "cli:error":
        store.setCliStreaming(false);
        store.appendChatMessage({ role: "system", content: data.message || "Error", timestamp: Date.now() });
        break;

      case "cli:aborted":
        store.setCliStreaming(false);
        store.appendChatMessage({ role: "system", content: "Respuesta detenida por el usuario.", timestamp: Date.now() });
        break;

      case "cli:permission_request":
        store.appendChatMessage({
          role: "permission",
          content: JSON.stringify({ requestId: data.requestId, toolName: data.toolName, input: data.input }),
          timestamp: Date.now(),
        });
        break;

      case "cli:permission_timeout":
        store.appendChatMessage({
          role: "system",
          content: `Permiso expirado: ${data.toolName} (60s timeout)`,
          timestamp: Date.now(),
        });
        break;

      case "cli:task_started":
        store.addCliTask({ id: data.taskId, description: data.description, status: "in_progress" });
        break;

      case "cli:task_progress":
        store.updateCliTask(data.taskId, { description: data.description, lastTool: data.lastTool, summary: data.summary });
        break;

      case "cli:task_done":
        store.updateCliTask(data.taskId, { status: data.status === "completed" ? "completed" : "failed", summary: data.summary });
        break;

      case "cli:prompt_suggestion":
        store.setCliPromptSuggestions(data.suggestions || []);
        break;

      case "cli:compact":
        store.setCliCompacted();
        store.appendChatMessage({ role: "system", content: "Contexto compactado — Claude sigue trabajando con resumen", timestamp: Date.now() });
        break;

      case "cli:tool_summary":
        store.appendChatMessage({ role: "system", content: `Resumen: ${data.summary}`, timestamp: Date.now() });
        break;

      case "cli:hook_event":
        if (data.hookEvent === "hook_started") {
          store.appendChatMessage({ role: "system", content: `Hook: ${data.hookName || "ejecutando"}...`, timestamp: Date.now() });
        }
        break;

      case "cli:files_persisted":
        if (data.userMessageId) {
          store.addCliCheckpoint({ userMessageId: data.userMessageId, timestamp: Date.now() });
        }
        break;

      case "cli:models_available":
        store.setCliAvailableModels(data.models || []);
        break;

      case "cli:model_changed":
        store.setCliCurrentModel(data.model);
        store.appendChatMessage({ role: "system", content: `Modelo cambiado a ${data.model}`, timestamp: Date.now() });
        break;

      case "cli:sprite_phrase":
        useOfficeStore.setState({ directorSpritePhrase: data.phrase });
        break;

      // ─── Companion events (local Gemma 4 agent) ───
      case "companion:user_message":
        store.appendCompanionMessage(data.message);
        store.setCompanionBusy(true);
        break;

      case "companion:thinking":
        store.setCompanionThinking(true);
        store.setCompanionActivity(
          typeof data.iteration === "number" && data.iteration > 0
            ? `Qwen analizando (paso ${data.iteration + 1})…`
            : "Qwen analizando…",
        );
        break;

      case "companion:assistant_message":
        store.setCompanionThinking(false);
        store.appendCompanionMessage(data.message);
        // Keep activity banner up as "Redactando respuesta" only if this is
        // a fresh partial (small content). On final (tool_calls or stop),
        // the done event clears it.
        if (data.message?.content && data.message.content.length > 0) {
          store.setCompanionActivity("Redactando respuesta…");
        }
        break;

      case "companion:tool_call_start":
        // Streaming already delivers the assistant turn with its tool_calls
        // array; no extra bubble needed here. Just drop the thinking flag.
        store.setCompanionThinking(false);
        store.setCompanionActivity(`Ejecutando ${data.name || "tool"}…`);
        break;

      case "companion:tool_call_result":
        store.appendCompanionMessage({
          id: `tc-result-${data.id}`,
          role: "tool",
          content: String(data.output || ""),
          toolCallId: data.id,
          toolName: data.name,
          timestamp: new Date().toISOString(),
        });
        store.setCompanionActivity(`${data.name || "Tool"}: resultado recibido`);
        break;

      case "companion:escalation-resolved":
        store.setCompanionActivity(null);
        break;

      case "companion:done":
        store.setCompanionBusy(false);
        store.setCompanionThinking(false);
        store.setCompanionActivity(null);
        break;

      case "companion:aborted":
        store.setCompanionBusy(false);
        store.setCompanionThinking(false);
        store.setCompanionActivity(null);
        store.appendCompanionMessage({
          id: `aborted-${Date.now()}`,
          role: "assistant",
          content: "Cancelado.",
          timestamp: new Date().toISOString(),
        });
        break;

      case "companion:error":
        store.setCompanionBusy(false);
        store.setCompanionThinking(false);
        store.appendCompanionMessage({
          id: `error-${Date.now()}`,
          role: "assistant",
          content: `Error: ${data.message || "desconocido"}`,
          timestamp: new Date().toISOString(),
        });
        break;

      case "companion:history_cleared":
        store.clearCompanionMessages();
        break;

      case "companion:escalated":
        store.setCompanionActivity("Esperando respuesta del gerente…");
        store.appendCompanionMessage({
          id: `escalated-${Date.now()}`,
          role: "assistant",
          content: `↗ Escalado al gerente. Motivo: ${data.reason || "razonamiento profundo"}.`,
          timestamp: new Date().toISOString(),
        });
        break;

      case "companion:meeting-started":
        store.setCompanionMeetingMode(true);
        store.setCompanionMeetingResumedFrom(data.resumedFrom ?? null);
        store.setCompanionMeetingId(data.meetingId ?? null);
        break;

      case "companion:meeting-stopped":
        store.setCompanionMeetingMode(false);
        store.setCompanionMeetingResumedFrom(null);
        store.setCompanionMeetingId(null);
        break;

      case "companion:meeting-segment":
        if (data.segment) store.appendMeetingSegment(data.segment);
        break;

      case "companion:meeting-memory":
        if (data.memory) store.setCompanionMeetingMemory(data.memory);
        break;

      case "companion:meeting-dispatch":
        if (data.dispatch) store.upsertMeetingDispatch(data.dispatch);
        break;

      case "companion:model-status": {
        const payload = data as {
          type: "companion:model-status";
          modelId: string;
          modelLoaded: boolean;
          lmStudioAvailable: boolean;
        };
        store.setCompanionLmStudioAvailable(payload.lmStudioAvailable);
        store.setCompanionModelStatus({
          modelId: payload.modelId,
          modelLoaded: payload.modelLoaded,
        });
        break;
      }

      // ─── Memory events ───
      case "memory:learning-ready": {
        const memData = data as { type: "memory:learning-ready"; count: number; agentName: string };
        store.addActivity({
          type: "activity",
          event: `${memData.agentName} aprendió ${memData.count} cosa(s) nueva(s)`,
          agentId: memData.agentName,
          agentName: memData.agentName,
          timestamp: new Date().toISOString(),
        });
        fetch(`/api/memory/pending`)
          .then((r) => r.json())
          .then((data) => store.setPendingLearnings(data.pending))
          .catch(() => {});
        break;
      }

      case "memory:updated": {
        fetch(`/api/memory`)
          .then((r) => r.json())
          .then((data) => store.setMemoryFiles(data.files))
          .catch(() => {});
        break;
      }

      // ─── Workflow events ───
      case "workflow:started": {
        const wfData = data as any;
        store.addActivity({
          type: "activity",
          event: `Workflow "${wfData.workflowName}" iniciado`,
          agentId: "workflow", agentName: "Workflow Engine",
          timestamp: new Date().toISOString(),
        });
        fetch(`/api/workflows/active`)
          .then((r) => r.json())
          .then((d) => store.setActiveWorkflows(d.workflows))
          .catch(() => {});
        break;
      }

      case "workflow:step-started": {
        fetch(`/api/workflows/active`)
          .then((r) => r.json())
          .then((d) => store.setActiveWorkflows(d.workflows))
          .catch(() => {});
        window.dispatchEvent(new CustomEvent("workflow:step-started", { detail: data }));
        break;
      }

      case "workflow:step-completed": {
        console.log("[ws] workflow:step-completed received:", JSON.stringify(data).slice(0, 300));
        fetch(`/api/workflows/active`)
          .then((r) => r.json())
          .then((d) => store.setActiveWorkflows(d.workflows))
          .catch(() => {});
        // Report to Johnny ONLY for steps without an agent (http-request, action)
        // Agent steps already report via their own chat tab
        const stepData = data as any;
        if (!stepData.hasAgent && stepData.output && stepData.output !== "approved" && stepData.output !== "auto-passed" && !stepData.output.startsWith("{\"")) {
          useOfficeStore.getState().setActiveSidebarSection(null);
          useOfficeStore.getState().setActiveTab("chat");

          const outputPreview = String(stepData.output).slice(0, 1000);
          fetch(`/api/cli/send`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: `[WORKFLOW RESULTADO] El step "${stepData.stepId}" del workflow completó exitosamente.\n\nResultado:\n${outputPreview}\n\nResume brevemente el resultado al usuario.` }),
          }).catch(() => {});
        }
        window.dispatchEvent(new CustomEvent("workflow:step-completed", { detail: data }));
        break;
      }

      case "workflow:gate-waiting": {
        fetch(`/api/workflows/active`)
          .then((r) => r.json())
          .then((d) => store.setActiveWorkflows(d.workflows))
          .catch(() => {});
        window.dispatchEvent(new CustomEvent("workflow:gate-waiting", { detail: data }));
        break;
      }

      case "workflow:failed": {
        console.log("[ws] workflow:failed received:", JSON.stringify(data).slice(0, 300));
        fetch(`/api/workflows/active`)
          .then((r) => r.json())
          .then((d) => store.setActiveWorkflows(d.workflows))
          .catch(() => {});

        // Send to Johnny ONLY for steps without an agent
        // Agent steps already report errors via their own chat tab
        const failData = data as any;
        if (!failData.hasAgent) {
          const failOutput = failData.output ? String(failData.output).slice(0, 1000) : "Sin respuesta";
          const workflowMsg = `[WORKFLOW RESULTADO] El step "${failData.stepId}" del workflow falló.\n\nError: ${failData.error || "Desconocido"}\n\nRespuesta del servidor:\n${failOutput}\n\nAnaliza qué pasó y sugiere qué hacer para solucionarlo.`;

          useOfficeStore.getState().setActiveSidebarSection(null);
          useOfficeStore.getState().setActiveTab("chat");

          fetch(`/api/cli/send`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: workflowMsg }),
          }).catch(() => {});
        }

        window.dispatchEvent(new CustomEvent("workflow:failed", { detail: data }));
        break;
      }

      case "workflow:step-data": {
        window.dispatchEvent(new CustomEvent("workflow:step-data", { detail: data }));
        break;
      }

      case "workflow:completed": {
        store.addActivity({
          type: "activity",
          event: "Workflow completado",
          agentId: "workflow", agentName: "Workflow Engine",
          timestamp: new Date().toISOString(),
        });
        fetch(`/api/workflows/active`)
          .then((r) => r.json())
          .then((d) => store.setActiveWorkflows(d.workflows))
          .catch(() => {});
        window.dispatchEvent(new CustomEvent("workflow:completed", { detail: data }));
        break;
      }

      // ─── Terminal events ───
      case "terminal:output": {
        const { line, lineType } = data as any;
        useOfficeStore.getState().appendTerminalOutput({
          text: line,
          type: lineType as "stdout" | "stderr" | "command" | "system",
        });
        break;
      }
      case "terminal:exit": {
        useOfficeStore.getState().setTerminalRunning(false);
        const { code } = data as any;
        useOfficeStore.getState().appendTerminalOutput({
          text: `\n[Proceso terminado con codigo ${code ?? "?"}]\n`,
          type: "system",
        });
        break;
      }
      case "terminal:created": {
        const { terminalId, name, createdBy } = data as any;
        useOfficeStore.getState().addTerminalTab({
          id: terminalId,
          name,
          createdBy,
          alive: true,
        });
        break;
      }
      case "terminal:closed": {
        const { terminalId } = data as any;
        useOfficeStore.getState().setTerminalAlive(terminalId, false);
        break;
      }

      // ─── API events ───
      case "api:request-started": {
        console.log(`[api] Request started: ${(data as any).method} ${(data as any).url}`);
        break;
      }
      case "api:request-completed": {
        const apiData = data as any;
        console.log(`[api] Request completed: ${apiData.status} (${apiData.duration}ms)`);
        // Tab-specific updates are handled by ApiRequestEditor's send() function directly
        break;
      }

      // ─── Workspace events ───
      case "workspace:saved": {
        useOfficeStore.getState().appendWorkspaceFeed({
          agentId: data.agentId,
          section: data.section,
          fileName: data.fileName,
          title: data.title,
          type: data.artifactType,
        });
        break;
      }
      case "workspace:analyzing": {
        useOfficeStore.getState().setWorkspaceAnalyzing(data.agentId);
        break;
      }

      // ─── Voice events ───
      case "voice:speech-meta": {
        const { speechId, agentId, chatId, text, duration, priority } = data as any;
        pendingVoiceMetas.set(speechId, { agentId, chatId, text, duration, priority });
        setTimeout(() => {
          if (pendingVoiceMetas.has(speechId)) {
            const meta = pendingVoiceMetas.get(speechId)!;
            pendingVoiceMetas.delete(speechId);
            store.enqueueVoice({ ...meta, audio: null, priority: meta.priority as any });
          }
        }, 5000);
        break;
      }

      case "voice:config-changed": {
        const { config } = data as any;
        store.setVoiceConfig(config);
        break;
      }

      case "voice:transcription": {
        const { text } = data as any;
        if (text && text.trim()) {
          // Put transcription in the chat input draft — user reviews and sends with Enter
          store.setChatDraft(text.trim());
        }
        break;
      }

      // ─── GitHub events ───
      case "github:updated": {
        const { resource } = data as any;
        if (resource === "pr") store.incrementPRRefresh();
        if (resource === "issue") store.incrementIssueRefresh();
        break;
      }

      // ─── Asana structured data ───
      case "asana:data": {
        const asanaStore = useOfficeStore.getState();
        asanaStore.setAsanaData((data as any).payload);
        break;
      }

      // ─── Activity log ───
      case "activity:new-entry": {
        const actStore = useOfficeStore.getState();
        actStore.addActivityEntry((data as any).entry);
        break;
      }

      // ─── MCP config changes ───
      case "mcp:config_changed": {
        store.appendChatMessage({
          role: "system",
          content: data.message || "MCP config actualizado",
          timestamp: Date.now(),
        });
        // Mark CLI session for restart if active
        if (store.cliStreaming || store.chatMessages.length > 0) {
          store.setCliNeedsRestart(true);
        }
        // Mark all active agent sessions for relaunch
        for (const proc of Object.values(store.agentProcesses)) {
          if (proc.status !== "done" && proc.status !== "error") {
            store.appendAgentMessage(proc.id, {
              role: "system",
              content: `⚡ MCP config cambio (${(data.servers || []).join(", ")}). Relanza para usar los nuevos servers.`,
              timestamp: Date.now(),
            });
            useOfficeStore.setState((state) => ({
              agentProcesses: {
                ...state.agentProcesses,
                [proc.id]: { ...state.agentProcesses[proc.id], needsRelaunch: true },
              },
            }));
          }
        }
        break;
      }
    }
  };

  ws.onclose = (event) => {
    (window as any).__oficina_ws = null;

    // Auth rejection — don't reconnect for remote clients
    if (event.code === 4001) {
      const isLocalHost = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
      if (!isLocalHost) {
        useOfficeStore.getState().clearSession();
        fetch("/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
        return; // Don't reconnect
      }
    }

    console.log(`[ws] disconnected, reconnecting in ${reconnectDelay}ms`);
    setTimeout(() => {
      reconnectDelay = Math.min(reconnectDelay * 2, MAX_DELAY);
      connectWS();
    }, reconnectDelay);
  };

  ws.onerror = () => {
    // Suppress error logs during reconnect attempts
  };
}
