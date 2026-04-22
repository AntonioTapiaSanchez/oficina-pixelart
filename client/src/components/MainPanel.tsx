import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import { MobileLayout } from "./MobileLayout";
import { computeBuildingGroups, deriveCategory } from "../pixi/buildingAssignment";
import { ChatPanel } from "./ChatPanel";
import { AgentTab } from "./AgentTab";
import { GlobalReport, AgentReportView } from "./ReportPanel";
import { AgentProfile } from "./AgentProfile";
import AgentPresence from "./AgentPresence";
import AgentAvatar from "./AgentAvatar";
import { GitPanel } from "./GitPanel";
import { MemoryPanel } from "./MemoryPanel";
import { WorkflowPanel } from "./WorkflowPanel";
import { ProjectDashboard } from "./ProjectDashboard";
import { Sidebar } from "./Sidebar";
import { ProjectPanel } from "./ProjectPanel";
import { MonitorPanel } from "./MonitorPanel";
import { TerminalTabs } from "./TerminalTabs";
import { ApiPanel } from "./ApiPanel";
import { AsanaPanel } from "./AsanaPanel";
import { setOnAgentLaunched } from "../ws-client";
import { panelBeigeStyle, insetBrownStyle, insetBeigeLightStyle, insetStyle, buttonSquareBeigeStyle, buttonSquareBrownStyle } from "../styles/themeStyles";
import type { ThemeId } from "../styles/themeStyles";
import { Bot } from "lucide-react";
import type { Agent, ActivityEvent } from "@oficina/shared";
import type { SidebarSection } from "../store";
import "./rpg-chat.css";

const STATE_LABELS: Record<string, string> = {
  idle: "Descansando",
  walking: "Caminando",
  working: "Trabajando",
  done: "Terminado",
  failed: "Error",
};

const STATE_COLORS: Record<string, string> = {
  idle: "var(--color-text-muted)",
  walking: "#b8860b",
  working: "var(--color-info)",
  done: "var(--color-success)",
  failed: "var(--color-error)",
};

const STATE_DOT: Record<string, string> = {
  idle: "○",
  walking: "◑",
  working: "●",
  done: "✓",
  failed: "✗",
};

function truncateRole(role: string, maxLen = 200): string {
  const firstLine = role.split("\n")[0];
  if (firstLine.length <= maxLen) return firstLine;
  return firstLine.slice(0, maxLen - 3) + "...";
}

export function MainPanel() {
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  const projectPath = useOfficeStore((s) => s.projectPath);
  const setProject = useOfficeStore((s) => s.setProject);
  const agents = useOfficeStore((s) => s.agents);
  const activity = useOfficeStore((s) => s.activity);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const selectedAgentId = useOfficeStore((s) => s.selectedAgentId);
  const theme = useOfficeStore((s) => s.theme);

  // Navigation from store (replaces local useState)
  const activeTab = useOfficeStore((s) => s.activeTab);
  const setActiveTab = useOfficeStore((s) => s.setActiveTab);
  const activeSidebar = useOfficeStore((s) => s.activeSidebarSection);
  const setActiveSidebar = useOfficeStore((s) => s.setActiveSidebarSection);

  const agentProcesses = useOfficeStore((s) => s.agentProcesses);
  const removeProcess = useOfficeStore((s) => s.removeAgentProcess);
  const personalities = useOfficeStore((s) => s.personalities);

  // When a new agent is launched (via ws-client), switch to its tab
  useEffect(() => {
    setOnAgentLaunched((agentId) => {
      setActiveTab(agentId);
    });
    return () => setOnAgentLaunched(null);
  }, []);

  // Fetch current branch on project connect for StatusBar
  useEffect(() => {
    if (!projectPath) return;
    const fetchBranch = () => {
      fetch(`/api/git/status`)
        .then((r) => r.json())
        .then((data) => {
          if (data.branch) useOfficeStore.getState().setCurrentBranch(data.branch);
        })
        .catch(() => {});
    };
    fetchBranch();
    const interval = setInterval(fetchBranch, 10000);
    return () => clearInterval(interval);
  }, [projectPath]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target.tagName === "TEXTAREA" || target.tagName === "INPUT";

      // Ctrl+L / Cmd+L — clear chat (works even in input)
      if ((e.ctrlKey || e.metaKey) && e.key === "l") {
        e.preventDefault();
        useOfficeStore.getState().clearChat();
        fetch(`/api/cli/stop`, { method: "POST" });
        handleTabClick("chat");
        return;
      }

      // Ctrl+1-7 — switch sidebar sections
      if ((e.ctrlKey || e.metaKey) && e.key >= "1" && e.key <= "7") {
        e.preventDefault();
        const sections: SidebarSection[] = ["proyecto", "git", "monitor", "workflows", "api", "terminal", "asana"];
        setActiveSidebar(sections[parseInt(e.key) - 1]);
        return;
      }

      // Ctrl+` — terminal
      if ((e.ctrlKey || e.metaKey) && e.key === "`") {
        e.preventDefault();
        setActiveSidebar("terminal");
        return;
      }

      // Ctrl+Tab / Ctrl+Shift+Tab — cycle agent tabs
      if (e.ctrlKey && e.key === "Tab") {
        e.preventDefault();
        const procIds = Object.keys(agentProcesses);
        if (procIds.length === 0) return;
        const currentIdx = procIds.indexOf(activeTab || "");
        if (e.shiftKey) {
          const prev = currentIdx <= 0 ? procIds[procIds.length - 1] : procIds[currentIdx - 1];
          handleTabClick(prev);
        } else {
          const next = currentIdx >= procIds.length - 1 ? procIds[0] : procIds[currentIdx + 1];
          handleTabClick(next);
        }
        return;
      }

      // Escape — go to chat tab (only if not in input)
      if (e.key === "Escape" && !isInput) {
        e.preventDefault();
        setActiveTab("chat");
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeTab, agentProcesses]);

  if (isMobile) return <MobileLayout />;

  // When clicking in canvas, show agent profile
  const canvasAgent = selectedAgentId && agents[selectedAgentId] && !agentProcesses[selectedAgentId]
    ? selectedAgentId : null;
  const effectiveTab = canvasAgent ? `profile:${canvasAgent}` : (activeTab || "chat");

  const handleTabClick = (tab: string) => {
    setActiveTab(tab);
    selectAgent(null); // clear canvas selection when clicking tabs
  };

  const launchAgentFromUI = async (agentType: string, prompt: string) => {
    const res = await fetch(`/api/agents/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agentType, prompt }),
    });
    const data = await res.json();
    if (data.agentId) {
      selectAgent(null);
      setActiveTab(data.agentId);
    }
  };

  // Analyze PR callback for GitPanel
  const analyzePR = (prNumber: number, prTitle: string) => {
    useOfficeStore.getState().setChatDraft(
      `Analiza el PR #${prNumber} "${prTitle}". Usa las herramientas getPullRequest y getPullRequestDiff para revisar los cambios. Explicame:\n1. Que hace este PR\n2. Archivos criticos modificados\n3. Riesgos potenciales de romper algo\n4. Sugerencias de mejora`
    );
    handleTabClick("chat");
  };

  // Analyze Issue callback for GitPanel
  const analyzeIssue = (issueNumber: number, issueTitle: string) => {
    useOfficeStore.getState().setChatDraft(
      `Analiza el issue #${issueNumber} "${issueTitle}". Explicame:\n1. Que pide este issue\n2. Archivos que probablemente se necesiten modificar\n3. Sugerencias de implementacion`
    );
    handleTabClick("chat");
  };

  // ─── Connecting state ──────────────────────────────────────
  const [connecting, setConnecting] = useState<{
    path: string;
    status: string;
    agents: Array<{ id: string; name: string; role: string }>;
    done: boolean;
  } | null>(null);

  // No project connected — show multi-project dashboard or connecting screen
  if (!projectPath) {
    const handleSelectProject = async (path: string) => {
      const name = path.split("/").pop() || path;
      setConnecting({ path, status: "Escaneando proyecto...", agents: [], done: false });

      try {
        // Step 1: Show scanning
        setConnecting((c) => c ? { ...c, status: "Buscando agentes en .claude/agents/..." } : null);

        const res = await fetch(`/api/connect`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ path }),
        });
        const data = await res.json();

        if (!res.ok) {
          setConnecting((c) => c ? { ...c, status: `Error: ${data.error || "No se pudo conectar"}`, done: true } : null);
          setTimeout(() => setConnecting(null), 3000);
          return;
        }

        // Step 2: Show agents found
        const agents = (data.agents || []).map((a: any) => ({
          id: a.id,
          name: a.name || a.id,
          role: (a.role || "").split("\n")[0].slice(0, 100),
        }));
        setConnecting((c) => c ? { ...c, status: `${agents.length} agentes encontrados`, agents, done: false } : null);

        // Step 3: Show profiles analyzed
        await new Promise((r) => setTimeout(r, 800));
        const profiles = data.officeConfig?.agentProfiles || {};
        const profileCount = Object.keys(profiles).length;
        setConnecting((c) => c ? {
          ...c,
          status: profileCount > 0 ? `${profileCount} perfiles analizados` : "Configuración lista",
          done: false,
        } : null);

        await new Promise((r) => setTimeout(r, 600));
        setConnecting((c) => c ? { ...c, status: "Conectado", done: true } : null);

        await new Promise((r) => setTimeout(r, 400));
        setProject(data.projectName, path, data.agents, { directorConfig: data.directorConfig, agentPersonalities: data.agentPersonalities });
        setConnecting(null);
      } catch {
        setConnecting((c) => c ? { ...c, status: "Error de conexión", done: true } : null);
        setTimeout(() => setConnecting(null), 3000);
      }
    };

    if (connecting) {
      return (
        <div style={{ ...panelContainer, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, background: "var(--color-bg-base)" }}>
          <h2 style={{ color: "var(--color-accent)", fontSize: "var(--font-size-md)", letterSpacing: 2 }}>
            {connecting.path.split("/").pop()}
          </h2>
          <p style={{ color: "var(--color-info)", fontSize: "var(--font-size-sm)", animation: connecting.done ? "none" : "pulse 1.5s infinite" }}>
            {connecting.status}
          </p>
          {connecting.agents.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 12, maxWidth: 500, width: "100%" }}>
              {connecting.agents.map((a, i) => (
                <div
                  key={a.id}
                  style={{
                    display: "flex", alignItems: "center", gap: 10, padding: "8px 12px",
                    background: "var(--color-bg-subtle)", border: "1px solid var(--color-border-subtle)", borderRadius: 4,
                    animation: `fadeIn 0.3s ease ${i * 0.1}s both`,
                  }}
                >
                  <Bot size={16} style={{ color: "var(--color-accent)", flexShrink: 0 }} />
                  <div>
                    <div style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)" }}>{a.name}</div>
                    <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", marginTop: 2 }}>{a.role}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    return (
      <div style={panelContainer}>
        <ProjectDashboard onSelectProject={handleSelectProject} />
      </div>
    );
  }

  // ─── renderContent — sidebar sections take priority ─────────
  const renderContent = () => {
    // Sidebar sections take priority
    if (activeSidebar === "proyecto") return <ProjectPanel />;
    if (activeSidebar === "git") return <GitPanel onAnalyzePR={analyzePR} onAnalyzeIssue={analyzeIssue} />;
    if (activeSidebar === "monitor") return (
      <MonitorPanel
        onLaunchAgent={launchAgentFromUI}
        directoryView={(onAgentClick: (id: string) => void) => (
          <DirectoryView
            agents={agents}
            activity={activity}
            onSelect={(id) => {
              if (id.startsWith("report:")) {
                setActiveTab(id);
              } else {
                onAgentClick(id);
              }
            }}
            onLaunchAgent={launchAgentFromUI}
          />
        )}
      />
    );
    if (activeSidebar === "workflows") return <WorkflowPanel />;
    if (activeSidebar === "api") return <ApiPanel />;
    if (activeSidebar === "asana") return <AsanaPanel />;
    if (activeSidebar === "terminal") return <TerminalTabs />;

    // Tab content — profile view from canvas selection
    if (effectiveTab.startsWith("profile:")) {
      const agentId = effectiveTab.replace("profile:", "");
      const agent = agents[agentId];
      if (!agent) return null;
      return (
        <AgentProfile
          agent={agent}
          onClose={() => selectAgent(null)}
          onLaunch={launchAgentFromUI}
          onReport={(id) => setActiveTab(`report:${id}`)}
        />
      );
    }

    // Chat tab
    if (effectiveTab === "chat") return <ChatPanel />;

    // Agent process tabs
    const proc = agentProcesses[effectiveTab];
    if (proc) {
      const knownAgent = agents[proc.agentType];
      return (
        <AgentTab
          agentProcessId={proc.id}
          agentType={proc.agentType}
          agentName={knownAgent?.name || proc.agentType}
        />
      );
    }

    // Report views
    if (effectiveTab.startsWith("report:")) {
      return (
        <AgentReportView
          agentId={effectiveTab.replace("report:", "")}
          onClose={() => setActiveTab("chat")}
        />
      );
    }

    // Status (global report)
    if (effectiveTab === "status") return <GlobalReport />;

    // Fallback to chat
    return <ChatPanel />;
  };

  // Determine content style based on what's showing
  const getContentStyle = (): React.CSSProperties => {
    if (activeSidebar === "workflows" || activeSidebar === "git" || activeSidebar === "proyecto" || activeSidebar === "monitor" || activeSidebar === "api" || activeSidebar === "asana") return tabContent;
    if (activeSidebar === "terminal") return tabContent;
    if (effectiveTab === "chat" || agentProcesses[effectiveTab] || effectiveTab.startsWith("profile:")) return tabContentChat;
    return tabContent;
  };

  return (
    <div style={panelContainer}>
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Sidebar on the left */}
        <Sidebar />

        {/* Main content area */}
        <div style={{ display: "flex", flexDirection: "column", flex: 1, overflow: "hidden" }}>
          {/* Tab bar — ONLY Chat + agent process tabs */}
          <div style={tabBarStyle(theme)}>
            <TabButton
              label="Chat"
              active={effectiveTab === "chat" && !activeSidebar}
              onClick={() => handleTabClick("chat")}
              color="var(--color-warning)"
              dot=">"
              theme={theme}
            />

            {/* Active agent processes */}
            {Object.values(agentProcesses).map((ap, _i, allProcs) => {
              const knownAgent = agents[ap.agentType];
              const baseName = knownAgent?.name || ap.agentType;
              const siblingsOfType = allProcs.filter((p) => p.agentType === ap.agentType);
              const label = siblingsOfType.length > 1
                ? `${baseName} #${siblingsOfType.indexOf(ap) + 1}`
                : baseName;
              const color = ap.status === "done" ? "var(--color-success)" : ap.status === "error" ? "var(--color-error)" : ap.status === "archived" ? "var(--color-text-secondary)" : ap.status === "waiting_input" ? "var(--color-warning)" : "var(--color-info)";
              const dot = ap.status === "done" ? "✓" : ap.status === "error" ? "✗" : ap.status === "archived" ? "◆" : ap.status === "waiting_input" ? "?" : "●";
              const personality = personalities[ap.agentType];
              return (
                <div key={ap.id} style={{ display: "flex", alignItems: "stretch", position: "relative" }}>
                  {personality && (
                    <AgentAvatar
                      characterKey={personality.characterKey}
                      size="sm"
                      animation="none"
                      style={{ marginRight: 4, alignSelf: "center" }}
                    />
                  )}
                  <TabButton
                    label={label}
                    active={effectiveTab === ap.id && !activeSidebar}
                    onClick={() => handleTabClick(ap.id)}
                    color={color}
                    dot={dot}
                    theme={theme}
                  />
                  {ap.status === "waiting_input" && effectiveTab !== ap.id && (
                    <div className="rpg-tab-badge" />
                  )}
                  <button
                    onClick={async (e) => {
                      e.stopPropagation();
                      await fetch(`/api/agents/${ap.id}/dismiss`, { method: "POST" });
                      removeProcess(ap.id);
                      if (effectiveTab === ap.id) setActiveTab("chat");
                    }}
                    style={closeTabBtn}
                    title="Cerrar pestaña"
                  >
                    x
                  </button>
                </div>
              );
            })}
          </div>

          {/* Tab content + Agent presence overlay */}
          <div style={{ ...getContentStyle(), position: "relative" }}>
            {renderContent()}
            <AgentPresence
              activePanelId={effectiveTab}
              onGoToTab={(processId: string) => setActiveTab(processId)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Directory View ──────────────────────────────────────

function DirectoryView({
  agents,
  activity,
  onSelect,
  onLaunchAgent,
}: {
  agents: Record<string, Agent>;
  activity: ActivityEvent[];
  onSelect: (id: string) => void;
  onLaunchAgent: (agentType: string, prompt: string) => void;
}) {
  const theme = useOfficeStore((s) => s.theme);
  const [launchingAgent, setLaunchingAgent] = useState<string | null>(null);
  const [launchPrompt, setLaunchPrompt] = useState("");
  return (
    <>
      <h2 style={titleStyle}>DIRECTORIO DE AGENTES</h2>

      {computeBuildingGroups(agents).map((group) => (
        <div key={group.id} style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span style={accentDot(group.accentColor)} />
            <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-base)" }}>
              {group.name.toUpperCase()}
            </span>
          </div>

          {group.name === "Lobby" ? (
            <p style={{ paddingLeft: 16, color: "var(--color-text-secondary)", fontSize: "var(--font-size-base)" }}>
              Lobby — agentes idle aqui
            </p>
          ) : group.agentIds.length === 0 ? (
            <p style={{ paddingLeft: 16, color: "var(--color-text-secondary)", fontSize: "var(--font-size-base)", opacity: 0.6 }}>
              Sin agentes asignados
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 3, paddingLeft: 16 }}>
              {group.agentIds.map((agentId) => {
                const agent = agents[agentId];
                if (!agent) return null;
                return (
                  <div key={agentId} style={{ display: "flex", gap: 4, alignItems: "stretch", position: "relative", flexWrap: "wrap" }}>
                    <button onClick={() => onSelect(agentId)} style={{ ...agentRowStyleFn(theme), flex: 1 }}>
                      <span style={{ color: STATE_COLORS[agent.state], fontSize: "var(--font-size-md)", width: 16 }}>
                        {STATE_DOT[agent.state]}
                      </span>
                      <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-base)" }}>{agent.name}</span>
                      <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", marginLeft: "auto" }}>
                        {STATE_LABELS[agent.state]}
                      </span>
                    </button>
                    <button
                      onClick={() => onSelect(`report:${agentId}`)}
                      style={reportBtnStyleFn(theme)}
                      title="Ver reporte"
                    >
                      {"≡"}
                    </button>
                    <button
                      onClick={() => {
                        if (launchingAgent === agentId) {
                          setLaunchingAgent(null);
                        } else {
                          setLaunchingAgent(agentId);
                          setLaunchPrompt("");
                        }
                      }}
                      style={launchBtnStyleFn(theme)}
                      title="Lanzar agente"
                    >
                      {"▶"}
                    </button>
                    {launchingAgent === agentId && (
                      <div style={launchFormStyle}>
                        <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", marginBottom: 6 }}>
                          Prompt (opcional — Enter vacio usa default):
                        </p>
                        <input
                          value={launchPrompt}
                          onChange={(e) => setLaunchPrompt(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              const prompt = launchPrompt.trim() || `Ejecuta tu funcion principal. Muestra las opciones disponibles.`;
                              onLaunchAgent(agentId, prompt);
                              setLaunchPrompt("");
                              setLaunchingAgent(null);
                            }
                            if (e.key === "Escape") setLaunchingAgent(null);
                          }}
                          placeholder="Enter para lanzar con default..."
                          style={launchInputStyleFn(theme)}
                          autoFocus
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}

      <div style={divider} />

      {/* Activity Feed */}
      <h3 style={sectionTitle}>ACTIVIDAD RECIENTE</h3>
      {activity.length === 0 ? (
        <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-base)" }}>Sin actividad. Lanza un agente para verlo aqui.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {activity.slice(0, 15).map((a, i) => (
            <div key={i} style={activityRow}>
              <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", minWidth: 50 }}>
                {new Date(a.timestamp).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </span>
              <span style={{ color: eventColor(a.event), fontSize: "var(--font-size-sm)" }}>
                {eventIcon(a.event)}
              </span>
              <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)" }}>{a.agentName}</span>
              <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>{eventLabel(a.event)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ─── Agent View ──────────────────────────────────────────

function AgentView({ agent, activity }: { agent: Agent; activity: ActivityEvent[] }) {
  const theme = useOfficeStore((s) => s.theme);
  const category = deriveCategory(agent);
  const categoryNames: Record<string, string> = {
    debugging: "Debugging", testing: "Testing", desarrollo: "Desarrollo",
    analisis: "Analisis", general: "General",
  };
  const categoryColors: Record<string, string> = {
    debugging: "#e94560", testing: "#53d8fb", desarrollo: "var(--color-success)",
    analisis: "#8b5cf6", general: "#ffaa00",
  };
  const agentActivity = activity.filter((a) => a.agentId === agent.id);

  return (
    <>
      {/* Header */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: "50%",
              background: STATE_COLORS[agent.state],
              display: "inline-block",
              flexShrink: 0,
            }}
          />
          <h2 style={{ color: "var(--color-accent)", fontSize: 15, margin: 0 }}>{agent.name}</h2>
        </div>
        <p style={{ color: "var(--color-info)", fontSize: "var(--font-size-sm)", marginBottom: 2 }}>{agent.id}</p>
        <p style={{ color: categoryColors[category] || "#ffaa00", fontSize: "var(--font-size-sm)" }}>
          {categoryNames[category] || "General"}
        </p>
      </div>

      {/* Estado */}
      <div style={section}>
        <h3 style={sectionTitle}>ESTADO</h3>
        <span style={{ color: STATE_COLORS[agent.state], fontSize: "var(--font-size-base)" }}>
          {STATE_DOT[agent.state]} {STATE_LABELS[agent.state]}
        </span>
      </div>

      {/* Progreso */}
      {agent.progress && (
        <div style={section}>
          <h3 style={sectionTitle}>PROGRESO</h3>
          <p style={{ marginBottom: 8, fontSize: "var(--font-size-sm)", lineHeight: 1.6, color: "var(--color-text-primary)" }}>{agent.progress.label}</p>
          <div style={{ background: "rgba(0,0,0,0.2)", height: 14, borderRadius: 3 }}>
            <div
              style={{
                background: "var(--color-accent)",
                height: "100%",
                borderRadius: 3,
                width: `${(agent.progress.current / agent.progress.total) * 100}%`,
                transition: "width 0.3s ease",
              }}
            />
          </div>
          <p style={{ marginTop: 4, fontSize: "var(--font-size-sm)", color: "var(--color-text-secondary)" }}>
            {agent.progress.current} / {agent.progress.total}
          </p>
        </div>
      )}

      <div style={divider} />

      {/* Personalidad */}
      <div style={section}>
        <h3 style={sectionTitle}>PERSONALIDAD</h3>
        <p style={{ fontSize: "var(--font-size-sm)", lineHeight: 1.8, color: "var(--color-text-primary)" }}>{agent.personality}</p>
      </div>

      {/* Rol */}
      <div style={section}>
        <h3 style={sectionTitle}>ROL</h3>
        <p style={{ fontSize: "var(--font-size-sm)", lineHeight: 1.8, color: "var(--color-text-primary)" }}>{truncateRole(agent.role)}</p>
      </div>

      <div style={divider} />

      {/* Resultados / Actividad del agente */}
      <div style={section}>
        <h3 style={sectionTitle}>ACTIVIDAD</h3>
        {agentActivity.length === 0 ? (
          <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-base)" }}>Sin actividad registrada</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {agentActivity.slice(0, 20).map((a, i) => (
              <div key={i} style={activityRow}>
                <span style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", minWidth: 50 }}>
                  {new Date(a.timestamp).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                </span>
                <span style={{ color: eventColor(a.event), fontSize: "var(--font-size-sm)" }}>
                  {eventIcon(a.event)} {eventLabel(a.event)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={divider} />

      {/* Output placeholder */}
      <div style={section}>
        <h3 style={sectionTitle}>RESULTADO</h3>
        <div
          style={{
            ...insetBrownStyle(theme),
            padding: 12,
            minHeight: 80,
            fontSize: "var(--font-size-sm)",
            color: "var(--color-text-primary)",
            fontFamily: "monospace",
            lineHeight: 1.6,
          }}
        >
          {agent.state === "working" ? (
            <span style={{ color: "var(--color-info)" }}>Trabajando...</span>
          ) : agent.state === "done" ? (
            <span style={{ color: "var(--color-success)" }}>Completado. Resultado pendiente de integracion.</span>
          ) : agent.state === "failed" ? (
            <span style={{ color: "var(--color-error)" }}>Error. Revisa los logs del agente.</span>
          ) : (
            "Esperando actividad..."
          )}
        </div>
      </div>
    </>
  );
}

// ─── Tab Button ──────────────────────────────────────────

function TabButton({
  label,
  active,
  onClick,
  color,
  dot,
  mini,
  theme,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  color: string;
  dot?: string;
  mini?: boolean;
  theme: ThemeId;
}) {
  if (theme === "dark-minimal") {
    return (
      <button
        onClick={onClick}
        className={active ? "dm-tab dm-tab-active" : "dm-tab"}
        style={{
          fontSize: mini ? 11 : 13,
          padding: mini ? "4px 8px" : "6px 12px",
          display: "flex",
          alignItems: "center",
          gap: 5,
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        {dot && <span style={{ color, fontSize: mini ? 11 : 13 }}>{dot}</span>}
        {label}
      </button>
    );
  }

  return (
    <button
      onClick={onClick}
      style={{
        background: active ? "var(--color-bg-element)" : "none",
        border: "none",
        borderRadius: 6,
        color: active ? "var(--color-text-primary)" : "var(--color-text-secondary)",
        fontFamily: "inherit",
        fontSize: mini ? 11 : 13,
        padding: mini ? "4px 8px" : "6px 12px",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: 5,
        whiteSpace: "nowrap",
        flexShrink: 0,
        transition: "all 0.15s ease",
      }}
    >
      {dot && <span style={{ color, fontSize: mini ? 11 : 13 }}>{dot}</span>}
      {label}
    </button>
  );
}

// ─── Helpers ─────────────────────────────────────────────

function eventColor(event: string): string {
  if (event.includes("start")) return "var(--color-info)";
  if (event.includes("complete") || event.includes("done")) return "var(--color-success)";
  if (event.includes("error") || event.includes("fail")) return "var(--color-error)";
  return "var(--color-text-muted)";
}

function eventIcon(event: string): string {
  if (event.includes("start")) return "▶";
  if (event.includes("complete") || event.includes("done")) return "✓";
  if (event.includes("error") || event.includes("fail")) return "✗";
  if (event.includes("progress")) return "◑";
  return "·";
}

function eventLabel(event: string): string {
  if (event.includes("start")) return "inicio";
  if (event.includes("complete")) return "completado";
  if (event.includes("error")) return "error";
  if (event.includes("progress")) return "progreso";
  return event;
}

function accentDot(color: number): React.CSSProperties {
  return {
    display: "inline-block",
    width: 4,
    height: 14,
    background: `#${color.toString(16).padStart(6, "0")}`,
    borderRadius: 2,
    opacity: 0.8,
  };
}

// ─── Styles ──────────────────────────────────────────────

const panelContainer: React.CSSProperties = {
  flex: 1,
  background: "var(--color-bg-base)",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
};

function tabBarStyle(theme: ThemeId): React.CSSProperties {
  return {
    display: "flex",
    ...panelBeigeStyle(theme),
    overflowX: "auto",
    flexShrink: 0,
    padding: "2px 6px",
    gap: 4,
    scrollbarWidth: "thin",
    scrollbarColor: "var(--color-text-muted) transparent",
  };
}

const tabContent: React.CSSProperties = {
  flex: 1,
  padding: 20,
  overflowY: "auto",
};

const tabContentChat: React.CSSProperties = {
  flex: 1,
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
};

const titleStyle: React.CSSProperties = {
  color: "var(--color-text-primary)",
  fontSize: 15,
  marginBottom: 16,
  letterSpacing: 2,
};

function agentRowStyleFn(theme: ThemeId): React.CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "6px 10px",
    background: "none",
    ...insetBeigeLightStyle(theme),
    cursor: "pointer",
    fontFamily: "inherit",
    textAlign: "left" as const,
  };
}

const section: React.CSSProperties = { marginBottom: 14 };

const sectionTitle: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-sm)",
  marginBottom: 6,
  letterSpacing: 2,
};

const closeTabBtn: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "var(--color-text-primary)",
  fontFamily: "inherit",
  fontSize: "var(--font-size-sm)",
  cursor: "pointer",
  padding: "0 4px",
  lineHeight: 1,
};

const divider: React.CSSProperties = {
  height: 1,
  background: "var(--color-border-subtle)",
  marginBottom: 14,
  opacity: 0.4,
};

function reportBtnStyleFn(theme: ThemeId): React.CSSProperties {
  return {
    background: "none",
    ...buttonSquareBeigeStyle(theme),
    color: "var(--color-info)",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    cursor: "pointer",
    padding: "0 4px",
  };
}

function launchBtnStyleFn(theme: ThemeId): React.CSSProperties {
  return {
    background: "none",
    ...buttonSquareBrownStyle(theme),
    color: "var(--color-success)",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    cursor: "pointer",
    padding: "0 4px",
  };
}

const launchFormStyle: React.CSSProperties = {
  position: "absolute" as const,
  right: 0,
  top: "100%",
  zIndex: 10,
  marginTop: 4,
};

function launchInputStyleFn(theme: ThemeId): React.CSSProperties {
  return {
    width: 280,
    padding: "8px 12px",
    background: "none",
    ...insetStyle(theme),
    color: "var(--color-text-primary)",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    outline: "none",
  };
}

const activityRow: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "3px 0",
};
