import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";

import "./rpg-chat.css";

// ─── Types ──────────────────────────────────────────────

interface AgentRunDetail {
  time: string;
  prompt: string;
  duration: number;
  cost: number;
  result: "success" | "error" | "cancelled";
  summary?: string;
}

interface AgentHealth {
  id: string;
  name: string;
  role: string;
  state: string;
  todayRuns: number;
  totalCost: number;
  totalDuration: number;
  runs: AgentRunDetail[];
}

interface ProjectHealth {
  projectName: string;
  date: string;
  gitStatus: {
    branch: string;
    uncommittedChanges: number;
    todayCommits: number;
    recentCommits: { hash: string; message: string; date: string }[];
  };
  agentActivity: {
    totalAgents: number;
    activeToday: number;
    totalRunsToday: number;
    totalCostToday: number;
    agents: AgentHealth[];
  };
  recentActivity: { time: string; agent: string; action: string; result: "success" | "error" | "info" }[];
}

// ─── Helpers ─────────────────────────────────────────────

function fmtDuration(ms: number): string {
  if (ms < 1000) return "<1s";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
}

function fmtCost(usd: number): string {
  if (usd === 0) return "$0";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

const STATE_DOT: Record<string, { icon: string; color: string }> = {
  idle: { icon: "○", color: "var(--color-text-muted)" },
  working: { icon: "●", color: "#4ade80" },
  waiting_input: { icon: "?", color: "var(--color-accent)" },
  done: { icon: "✓", color: "#22c55e" },
  failed: { icon: "✗", color: "#f87171" },
};

// ─── Global Report ───────────────────────────────────────

export function GlobalReport() {
  const [health, setHealth] = useState<ProjectHealth | null>(null);

  useEffect(() => {
    const load = () => {
      fetch(`/api/office/health`)
        .then((r) => r.json())
        .then(setHealth)
        .catch(() => {});
    };
    load();
    const interval = setInterval(load, 15000);
    return () => clearInterval(interval);
  }, []);

  if (!health) return <p style={{ color: "var(--color-text-secondary)", padding: 20, fontSize: "var(--font-size-sm)" }}>Cargando estado...</p>;

  const { gitStatus, agentActivity } = health;
  const activeAgents = agentActivity.agents.filter((a) => a.todayRuns > 0);
  const successCount = activeAgents.reduce((sum, a) => sum + a.runs.filter((r) => r.result === "success").length, 0);
  const errorCount = activeAgents.reduce((sum, a) => sum + a.runs.filter((r) => r.result === "error").length, 0);

  return (
    <div style={{ padding: 20, overflowY: "auto", height: "100%", display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Header */}
      <div>
        <h2 style={titleStyle}>REPORTE DEL DIA</h2>
        <p style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>
          {health.projectName} — {health.date}
        </p>
      </div>

      {/* ── Resumen rapido ── */}
      <div style={metricsGrid}>
        <MetricCard label="Tareas" value={String(agentActivity.totalRunsToday)} color="var(--color-text-primary)" />
        <MetricCard label="Exitosas" value={String(successCount)} color="#4ade80" />
        <MetricCard label="Errores" value={String(errorCount)} color={errorCount > 0 ? "#f87171" : "var(--color-text-muted)"} />
        <MetricCard label="Costo" value={fmtCost(agentActivity.totalCostToday)} color="var(--color-accent)" />
      </div>

      {/* ── Trabajo por agente ── */}
      {activeAgents.length > 0 && (
        <Section title="TRABAJO DE HOY">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {activeAgents.map((agent) => {
              const dot = STATE_DOT[agent.state] || STATE_DOT.idle;
              return (
                <div key={agent.id} style={agentCardStyle}>
                  {/* Agent header */}
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                    <span style={{ color: dot.color, fontSize: "var(--font-size-base)" }}>{dot.icon}</span>
                    <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)", fontWeight: "bold", flex: 1 }}>
                      {agent.name}
                    </span>
                    <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)" }}>
                      {agent.todayRuns} tarea{agent.todayRuns !== 1 ? "s" : ""} — {fmtDuration(agent.totalDuration)} — {fmtCost(agent.totalCost)}
                    </span>
                  </div>
                  {/* Agent role */}
                  {agent.role && (
                    <p style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", margin: "0 0 6px 20px", fontStyle: "italic" }}>
                      {agent.role}
                    </p>
                  )}
                  {/* Run list */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 2, marginLeft: 20 }}>
                    {agent.runs.map((run, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 6, fontSize: "var(--font-size-sm)" }}>
                        <span style={{ color: run.result === "success" ? "#4ade80" : "#f87171", flexShrink: 0 }}>
                          {run.result === "success" ? "✓" : "✗"}
                        </span>
                        <span style={{ color: "var(--color-text-secondary)", flex: 1 }}>
                          {run.summary || run.prompt.slice(0, 80)}
                        </span>
                        <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", flexShrink: 0 }}>
                          {run.time} — {fmtDuration(run.duration)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {/* ── Agentes sin actividad ── */}
      {agentActivity.agents.filter((a) => a.todayRuns === 0).length > 0 && (
        <Section title="SIN ACTIVIDAD HOY">
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {agentActivity.agents.filter((a) => a.todayRuns === 0).map((agent) => (
              <span key={agent.id} style={{
                color: "var(--color-text-muted)",
                fontSize: "var(--font-size-xs)",
                background: "rgba(0,0,0,0.15)",
                padding: "3px 8px",
                borderRadius: 4,
              }}>
                {agent.name}
              </span>
            ))}
          </div>
        </Section>
      )}

      {/* ── Git ── */}
      <Section title="GIT">
        <div style={metricsGrid}>
          <MetricCard label="Branch" value={gitStatus.branch || "—"} color="#4ade80" />
          <MetricCard
            label="Sin commitear"
            value={String(gitStatus.uncommittedChanges)}
            color={gitStatus.uncommittedChanges > 0 ? "#facc15" : "#4ade80"}
          />
          <MetricCard label="Commits hoy" value={String(gitStatus.todayCommits)} color="var(--color-text-primary)" />
        </div>
        {gitStatus.recentCommits.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", display: "block", marginBottom: 6 }}>ULTIMOS COMMITS</span>
            {gitStatus.recentCommits.map((c, i) => (
              <div key={i} style={commitRow}>
                <span style={{ color: "var(--color-accent)", fontSize: "var(--font-size-sm)", fontFamily: "var(--font-family)", flexShrink: 0 }}>
                  {c.hash}
                </span>
                <span style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {c.message}
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

// ─── Section ─────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={sectionStyle}>
      <h3 style={sectionTitleStyle}>{title}</h3>
      {children}
    </div>
  );
}

// ─── Metric Card ─────────────────────────────────────────

function MetricCard({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={metricCardStyle}>
      <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>{label}</span>
      <span style={{ color, fontSize: "var(--font-size-md)", fontWeight: "bold" }}>{value}</span>
    </div>
  );
}

// ─── Agent Report ────────────────────────────────────────

export function AgentReportView({ agentId, onClose }: { agentId: string; onClose: () => void }) {
  const [report, setReport] = useState<any>(null);
  const agents = useOfficeStore((s) => s.agents);
  const known = agents[agentId];

  useEffect(() => {
    fetch(`/api/office/report/${agentId}`)
      .then((r) => r.json())
      .then(setReport)
      .catch(() => {});
  }, [agentId]);

  if (!report) return <p style={{ color: "var(--color-text-secondary)", padding: 20, fontSize: "var(--font-size-sm)" }}>Cargando...</p>;

  return (
    <div style={{ padding: 20, overflowY: "auto", height: "100%" }}>
      <button onClick={onClose} style={backBtn}>{"<"} Volver al Reporte</button>

      <h2 style={{ color: "var(--color-accent)", fontSize: 16, marginBottom: 6 }}>
        {known?.name || agentId}
      </h2>
      <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", marginBottom: 16 }}>{agentId}</p>

      <div style={{ display: "flex", gap: 14, marginBottom: 20 }}>
        <div style={summaryCard}>
          <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>TOTAL</p>
          <p style={{ color: "#4ade80", fontSize: 18 }}>{report.totalRuns}</p>
          <p style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>ejecuciones</p>
        </div>
        <div style={summaryCard}>
          <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>HOY</p>
          <p style={{ color: "#22c55e", fontSize: 18 }}>{report.todayRuns?.length || 0}</p>
          <p style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>ejecuciones</p>
        </div>
      </div>

      <h3 style={sectionTitleStyle}>HISTORIAL DE HOY</h3>

      {(!report.todayRuns || report.todayRuns.length === 0) ? (
        <p style={{ color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)" }}>Sin ejecuciones hoy.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {report.todayRuns.map((run: any, i: number) => (
            <div key={i} style={runCardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ color: run.result === "success" ? "#4ade80" : "#f87171", fontSize: "var(--font-size-base)" }}>
                  {run.result === "success" ? "✓ Exitoso" : "✗ Error"}
                </span>
                <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>
                  {new Date(run.timestamp).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              <p style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)", marginBottom: 6, lineHeight: 1.6 }}>
                {run.prompt}
              </p>
              {run.summary && (
                <div style={{
                  background: "rgba(0,0,0,0.2)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  borderRadius: 4,
                  padding: 10,
                  marginTop: 4,
                }}>
                  <pre style={{ margin: 0, fontSize: "var(--font-size-sm)", color: "var(--color-text-secondary)", whiteSpace: "pre-wrap", lineHeight: 1.6, fontFamily: "monospace" }}>
                    {run.summary}
                  </pre>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────

const titleStyle: React.CSSProperties = {
  color: "var(--color-accent)", fontSize: 15, marginBottom: 4, letterSpacing: 2,
};

const sectionStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.2)",
  border: "1px solid rgba(255,255,255,0.08)",
  borderRadius: 6,
  padding: 16,
};

const sectionTitleStyle: React.CSSProperties = {
  color: "var(--color-text-primary)", fontSize: "var(--font-size-base)", marginBottom: 12, letterSpacing: 2,
};

const metricsGrid: React.CSSProperties = {
  display: "flex", gap: 10, flexWrap: "wrap",
};

const metricCardStyle: React.CSSProperties = {
  display: "flex", flexDirection: "column", gap: 4,
  background: "rgba(0,0,0,0.15)",
  border: "1px solid rgba(255,255,255,0.06)",
  borderRadius: 4,
  padding: "10px 14px",
  flex: "1 1 80px",
  minWidth: 80,
};

const agentCardStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.15)",
  border: "1px solid rgba(255,255,255,0.06)",
  borderRadius: 6,
  padding: "10px 12px",
};

const commitRow: React.CSSProperties = {
  display: "flex", gap: 8, alignItems: "center",
  padding: "3px 0",
};

const summaryCard: React.CSSProperties = {
  background: "rgba(0,0,0,0.2)",
  border: "1px solid rgba(255,255,255,0.08)",
  borderRadius: 6,
  padding: "12px 18px",
  textAlign: "center",
  flex: "1 1 80px",
};

const runCardStyle: React.CSSProperties = {
  background: "rgba(0,0,0,0.15)",
  border: "1px solid rgba(255,255,255,0.06)",
  borderRadius: 6,
  padding: "12px 14px",
};

const backBtn: React.CSSProperties = {
  background: "none", border: "none", color: "var(--color-accent)",
  fontFamily: "inherit", fontSize: "var(--font-size-base)", cursor: "pointer",
  marginBottom: 16, padding: 0,
};
