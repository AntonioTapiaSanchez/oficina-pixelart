import { useState } from "react";
import { ScrollText, Briefcase } from "lucide-react";
import { GlobalReport } from "./ReportPanel";
import { MemoryPanel } from "./MemoryPanel";
import { AgentProfile } from "./AgentProfile";
import { ActivityTimeline } from "./ActivityTimeline";
import { JohnnyWorkspace } from "./JohnnyWorkspace";
import { useOfficeStore } from "../store";

type MonitorTab = "agentes" | "directorio" | "memoria" | "registro" | "escritorio";

interface MonitorPanelProps {
  directoryView?: (onAgentClick: (id: string) => void) => React.ReactNode;
  onLaunchAgent?: (agentType: string, prompt: string) => void;
}

export function MonitorPanel({ directoryView, onLaunchAgent }: MonitorPanelProps) {
  const [tab, setTab] = useState<MonitorTab>("agentes");
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const pendingCount = useOfficeStore((s) => s.pendingLearnings.length);
  const agents = useOfficeStore((s) => s.agents);

  // If an agent is selected, show its profile with workspace
  if (selectedAgentId) {
    const agent = agents[selectedAgentId];
    if (agent) {
      return (
        <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
          <div style={{ ...tabBarStyle, gap: 8 }}>
            <button onClick={() => setSelectedAgentId(null)} style={backBtnStyle}>
              ← Volver
            </button>
            <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)" }}>
              {agent.name}
            </span>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "12px" }}>
            <AgentProfile
              agent={agent}
              onClose={() => setSelectedAgentId(null)}
              onLaunch={onLaunchAgent || (() => {})}
              onReport={() => {}}
            />
          </div>
        </div>
      );
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={tabBarStyle}>
        <button
          onClick={() => setTab("agentes")}
          style={{ ...tabBtnStyle, background: tab === "agentes" ? "rgba(139,69,19,0.3)" : "transparent" }}
        >
          Estado
        </button>
        {directoryView && (
          <button
            onClick={() => setTab("directorio")}
            style={{ ...tabBtnStyle, background: tab === "directorio" ? "rgba(139,69,19,0.3)" : "transparent" }}
          >
            Directorio
          </button>
        )}
        <button
          onClick={() => setTab("memoria")}
          style={{ ...tabBtnStyle, background: tab === "memoria" ? "rgba(139,69,19,0.3)" : "transparent" }}
        >
          Memoria {pendingCount > 0 && <span style={badgeStyle}>{pendingCount}</span>}
        </button>
        <button
          onClick={() => setTab("registro")}
          style={{ ...tabBtnStyle, background: tab === "registro" ? "rgba(139,69,19,0.3)" : "transparent", display: "flex", alignItems: "center", gap: 4 }}
        >
          <ScrollText size={12} /> Registro
        </button>
        <button
          onClick={() => setTab("escritorio")}
          style={{ ...tabBtnStyle, background: tab === "escritorio" ? "rgba(139,69,19,0.3)" : "transparent", display: "flex", alignItems: "center", gap: 4 }}
        >
          <Briefcase size={12} /> Escritorio
        </button>
      </div>
      <div style={{ flex: 1, overflow: "hidden" }}>
        {tab === "agentes" && <GlobalReport />}
        {tab === "directorio" && directoryView && directoryView(setSelectedAgentId)}
        {tab === "memoria" && <MemoryPanel />}
        {tab === "registro" && <ActivityTimeline />}
        {tab === "escritorio" && <JohnnyWorkspace />}
      </div>
    </div>
  );
}

const tabBarStyle: React.CSSProperties = {
  display: "flex",
  gap: 4,
  padding: "8px 12px",
  borderBottom: "1px solid rgba(255,255,255,0.08)",
  flexShrink: 0,
  alignItems: "center",
};

const tabBtnStyle: React.CSSProperties = {
  padding: "6px 12px",
  border: "none",
  cursor: "pointer",
  fontSize: "var(--font-size-xs)",
  color: "var(--color-text-primary)",
  borderRadius: 4,
  position: "relative",
};

const backBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "var(--color-accent)",
  cursor: "pointer",
  fontSize: "var(--font-size-sm)",
  padding: "4px 8px",
};

const badgeStyle: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  background: "var(--color-error)",
  color: "#fff",
  borderRadius: 6,
  padding: "1px 4px",
  marginLeft: 6,
};
