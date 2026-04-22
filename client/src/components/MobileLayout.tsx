import { useState } from "react";
import { useOfficeStore } from "../store";
import { ChatPanel } from "./ChatPanel";
import { AgentTab } from "./AgentTab";
import { GitPanel } from "./GitPanel";
import { WorkflowPanel } from "./WorkflowPanel";
import { MessageSquare, Bot, BarChart3, GitBranch, Building2, type LucideIcon } from "lucide-react";

type MobileTab = "chat" | "agents" | "git" | "workflows" | "office";

export function MobileLayout() {
  const [tab, setTab] = useState<MobileTab>("chat");
  const agents = useOfficeStore((s) => s.agents);
  const agentProcesses = useOfficeStore((s) => s.agentProcesses);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);

  const runningAgents = Object.entries(agentProcesses).filter(
    ([, p]) => p.status === "processing" || p.status === "waiting_input"
  );

  return (
    <div className="mobile-layout">
      <div className="mobile-content">
        {tab === "chat" && <ChatPanel />}

        {tab === "agents" && !selectedAgent && (
          <div className="mobile-agent-list">
            {runningAgents.length === 0 && (
              <p style={{ padding: 16, opacity: 0.6 }}>No hay agentes activos</p>
            )}
            {runningAgents.map(([id, proc]) => (
              <div key={id} className="mobile-agent-card" onClick={() => setSelectedAgent(id)}>
                <span className="agent-status-dot" data-status={proc.status} />
                <span>{proc.agentType || id}</span>
              </div>
            ))}
          </div>
        )}

        {tab === "agents" && selectedAgent && (
          <>
            <button onClick={() => setSelectedAgent(null)} className="mobile-back-btn">← Agentes</button>
            <AgentTab
              agentProcessId={selectedAgent}
              agentType={agentProcesses[selectedAgent]?.agentType ?? selectedAgent}
              agentName={agentProcesses[selectedAgent]?.agentType ?? selectedAgent}
            />
          </>
        )}

        {tab === "git" && <GitPanel />}
        {tab === "workflows" && <WorkflowPanel />}

        {tab === "office" && (
          <div className="mobile-office-list">
            {Object.values(agents).map((agent) => (
              <div key={agent.id} className="mobile-agent-card">
                <span className="agent-status-dot" data-status={agent.state} />
                <div>
                  <strong>{agent.name}</strong>
                  <p style={{ fontSize: 12, opacity: 0.7, margin: 0 }}>{agent.role}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <nav className="mobile-tab-bar">
        {([
          ["chat", MessageSquare, "Chat"],
          ["agents", Bot, "Agentes"],
          ["git", GitBranch, "Git"],
          ["workflows", BarChart3, "Workflows"],
          ["office", Building2, "Oficina"],
        ] as [MobileTab, LucideIcon, string][]).map(([key, Icon, label]) => (
          <button key={key} className={`mobile-tab ${tab === key ? "active" : ""}`}
            onClick={() => { setTab(key); setSelectedAgent(null); }}>
            <Icon size={20} />
            <span className="mobile-tab-label">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
