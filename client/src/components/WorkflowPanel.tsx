import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import type { WorkflowSummary } from "@oficina/shared";
import { WorkflowRunnerView } from "./WorkflowRunner";
import { WorkflowEditor } from "./workflow/WorkflowEditor";
import { insetBeigeLightStyle, insetBrownStyle, insetStyle, buttonSquareBrownStyle, type ThemeId } from "../styles/themeStyles";

type InnerTab = "disponibles" | "activos" | "historial";

export function WorkflowPanel() {
  const [innerTab, setInnerTab] = useState<InnerTab>("disponibles");
  const [editorFile, setEditorFile] = useState<string | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const theme = useOfficeStore((s) => s.theme) as ThemeId;
  const availableWorkflows = useOfficeStore((s) => s.availableWorkflows);
  const setAvailableWorkflows = useOfficeStore((s) => s.setAvailableWorkflows);
  const activeWorkflows = useOfficeStore((s) => s.activeWorkflows);
  const setActiveWorkflows = useOfficeStore((s) => s.setActiveWorkflows);
  const workflowHistory = useOfficeStore((s) => s.workflowHistory);
  const setWorkflowHistory = useOfficeStore((s) => s.setWorkflowHistory);

  useEffect(() => {
    // Fetch available workflows on mount
    fetch(`/api/workflows`)
      .then((r) => r.json())
      .then((d) => setAvailableWorkflows(d.workflows || []))
      .catch(() => {});

    fetch(`/api/workflows/active`)
      .then((r) => r.json())
      .then((d) => setActiveWorkflows(d.workflows || []))
      .catch(() => {});

    fetch(`/api/workflows/history`)
      .then((r) => r.json())
      .then((d) => setWorkflowHistory(d.history || []))
      .catch(() => {});
  }, []);

  if (showEditor) {
    return (
      <WorkflowEditor
        filename={editorFile || undefined}
        onClose={() => { setShowEditor(false); setEditorFile(null); }}
      />
    );
  }

  return (
    <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12, height: "100%", overflow: "hidden" }}>
      <h2 style={titleStyle}>WORKFLOWS</h2>

      {/* Inner tab bar */}
      <div style={{ ...innerTabBar, alignItems: "center" }}>
        <InnerTabButton
          label="Disponibles"
          active={innerTab === "disponibles"}
          onClick={() => setInnerTab("disponibles")}
          count={availableWorkflows.length}
          theme={theme}
        />
        <InnerTabButton
          label="Activos"
          active={innerTab === "activos"}
          onClick={() => setInnerTab("activos")}
          count={activeWorkflows.length}
          highlight={activeWorkflows.length > 0}
          theme={theme}
        />
        <InnerTabButton
          label="Historial"
          active={innerTab === "historial"}
          onClick={() => setInnerTab("historial")}
          theme={theme}
        />
        <div style={{ flex: 1 }} />
        {innerTab === "disponibles" && (
          <button
            onClick={() => { setEditorFile(null); setShowEditor(true); }}
            style={{
              background: "var(--color-info)", color: "#fff", border: "none", borderRadius: 3,
              padding: "4px 10px", fontSize: "var(--font-size-xs)", cursor: "pointer",
            }}
          >
            + CREAR
          </button>
        )}
      </div>

      {/* Tab content */}
      <div style={tabContent}>
        {innerTab === "disponibles" && (
          <DisponiblesTab
            workflows={availableWorkflows}
            onLaunch={() => setInnerTab("activos")}
            onEdit={(filename) => { setEditorFile(filename); setShowEditor(true); }}
            onDelete={async (filename) => {
              try {
                const res = await fetch(`/api/workflows/file/${filename}`, { method: "DELETE" });
                if (res.ok) {
                  setAvailableWorkflows(availableWorkflows.filter((w) => w.filename !== filename));
                }
              } catch { /* ignore */ }
            }}
            onMove={async (from, to) => {
              try {
                const res = await fetch(`/api/workflows/move`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ from, to }),
                });
                if (res.ok) {
                  // Refresh list
                  const r = await fetch(`/api/workflows`);
                  const d = await r.json();
                  setAvailableWorkflows(d.workflows || []);
                }
              } catch { /* ignore */ }
            }}
          />
        )}
        {innerTab === "activos" && (
          <ActivosTab />
        )}
        {innerTab === "historial" && (
          <HistorialTab history={workflowHistory} />
        )}
      </div>
    </div>
  );
}

// ─── Disponibles Tab ─────────────────────────────────────

function getWorkflowFolder(filename: string): string {
  const idx = filename.lastIndexOf("/");
  return idx === -1 ? "" : filename.slice(0, idx);
}

function groupByFolder(workflows: WorkflowSummary[]): Map<string, WorkflowSummary[]> {
  const groups = new Map<string, WorkflowSummary[]>();
  for (const wf of workflows) {
    const folder = getWorkflowFolder(wf.filename);
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder)!.push(wf);
  }
  // Sort: root ("") first, then alphabetical
  return new Map([...groups.entries()].sort((a, b) => {
    if (a[0] === "") return -1;
    if (b[0] === "") return 1;
    return a[0].localeCompare(b[0]);
  }));
}

function DisponiblesTab({ workflows, onLaunch, onEdit, onDelete, onMove }: { workflows: WorkflowSummary[]; onLaunch: () => void; onEdit: (filename: string) => void; onDelete: (filename: string) => void; onMove: (from: string, to: string) => void }) {
  const [loading, setLoading] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const setActiveWorkflows = useOfficeStore((s) => s.setActiveWorkflows);
  const theme = useOfficeStore((s) => s.theme) as ThemeId;

  const handleExecute = async (workflow: WorkflowSummary) => {
    setLoading(true);
    try {
      await fetch(`/api/workflows/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: workflow.filename, variables: {} }),
      });
      const res = await fetch(`/api/workflows/active`);
      const d = await res.json();
      setActiveWorkflows(d.workflows || []);
      onLaunch();
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  const toggleFolder = (folder: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  };

  if (workflows.length === 0) {
    return <p style={emptyText}>Sin workflows definidos. Agrega archivos .yml en .claude/oficina/workflows/</p>;
  }

  const grouped = groupByFolder(workflows);
  const hasFolders = grouped.size > 1 || (grouped.size === 1 && !grouped.has(""));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {[...grouped.entries()].map(([folder, wfs]) => (
        <div key={folder || "__root__"}>
          {/* Folder header — only show if there are actual folders */}
          {hasFolders && (
            <button
              onClick={() => toggleFolder(folder)}
              style={{
                display: "flex", alignItems: "center", gap: 6, width: "100%",
                background: "none", border: "none", cursor: "pointer",
                padding: "6px 4px", color: "var(--color-accent)",
                fontSize: "var(--font-size-sm)", fontFamily: "inherit",
              }}
            >
              <span style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", width: 12, textAlign: "center" }}>
                {collapsedFolders.has(folder) ? "▶" : "▼"}
              </span>
              <span>{folder || "/ raiz"}</span>
              <span style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", marginLeft: "auto" }}>
                {wfs.length}
              </span>
            </button>
          )}
          {/* Workflow cards */}
          {!collapsedFolders.has(folder) && wfs.map((wf) => (
            <div key={wf.filename} style={{ ...cardStyle(theme), marginBottom: 6, marginLeft: hasFolders ? 16 : 0 }}>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                    <span style={{ color: "var(--color-warning)", fontSize: "var(--font-size-base)", fontWeight: "bold" }}>{wf.name}</span>
                    <span style={triggerBadge(wf.trigger)}>{wf.trigger}</span>
                  </div>
                  <p style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-sm)", lineHeight: 1.5, marginBottom: 4 }}>{wf.description}</p>
                  <p style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>{wf.stepCount} paso{wf.stepCount !== 1 ? "s" : ""}</p>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end" }}>
                  <button
                    style={{ ...launchBtnStyle(theme), opacity: loading ? 0.6 : 1 }}
                    onClick={() => handleExecute(wf)}
                    disabled={loading}
                    title={`Ejecutar ${wf.name} con los valores guardados`}
                  >
                    {loading ? "..." : "▶ Ejecutar"}
                  </button>
                  <button
                    onClick={() => onEdit(wf.filename)}
                    style={{
                      background: "transparent", border: "1px solid var(--color-border-subtle)", color: "var(--color-text-secondary)",
                      fontSize: "var(--font-size-xs)", padding: "2px 8px", borderRadius: 2, cursor: "pointer",
                    }}
                  >
                    EDITAR
                  </button>
                  <button
                    onClick={() => {
                      const currentFolder = getWorkflowFolder(wf.filename);
                      const baseName = wf.filename.split("/").pop() || wf.filename;
                      const folder = prompt(
                        `Mover "${wf.name}" a carpeta:\n(dejar vacio para raiz, ej: deploy, testing/e2e)`,
                        currentFolder,
                      );
                      if (folder === null) return;
                      const newFilename = folder.trim() ? `${folder.trim()}/${baseName}` : baseName;
                      if (newFilename !== wf.filename) onMove(wf.filename, newFilename);
                    }}
                    style={{
                      background: "transparent", border: "1px solid var(--color-border-subtle)", color: "var(--color-text-secondary)",
                      fontSize: "var(--font-size-xs)", padding: "2px 8px", borderRadius: 2, cursor: "pointer",
                    }}
                  >
                    MOVER
                  </button>
                  <button
                    onClick={() => { if (confirm(`¿Eliminar workflow "${wf.name}"?`)) onDelete(wf.filename); }}
                    style={{
                      background: "transparent", border: "1px solid #5a2a2a", color: "#c17070",
                      fontSize: "var(--font-size-xs)", padding: "2px 8px", borderRadius: 2, cursor: "pointer",
                    }}
                  >
                    ELIMINAR
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ─── Activos Tab ─────────────────────────────────────────

function ActivosTab() {
  const activeWorkflows = useOfficeStore((s) => s.activeWorkflows);
  const setActiveWorkflows = useOfficeStore((s) => s.setActiveWorkflows);

  const refresh = () => {
    fetch(`/api/workflows/active`)
      .then((r) => r.json())
      .then((d) => setActiveWorkflows(d.workflows || []))
      .catch(() => {});
  };

  // Auto-refresh every 3s while there are active workflows
  useEffect(() => {
    if (activeWorkflows.length === 0) return;
    const interval = setInterval(refresh, 3000);
    return () => clearInterval(interval);
  }, [activeWorkflows.length]);

  if (activeWorkflows.length === 0) {
    return <p style={emptyText}>Sin workflows activos en este momento.</p>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {activeWorkflows.map((wf) => (
        <WorkflowRunnerView key={wf.id} execution={wf} onUpdate={refresh} />
      ))}
    </div>
  );
}

// ─── Historial Tab ────────────────────────────────────────

function HistorialTab({ history }: { history: import("@oficina/shared").WorkflowExecution[] }) {
  const theme = useOfficeStore((s) => s.theme) as ThemeId;
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (history.length === 0) {
    return <p style={emptyText}>Sin historial de ejecuciones.</p>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {history.map((wf) => (
        <div key={wf.id} style={cardStyle(theme)}>
          <div
            style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}
            onClick={() => setExpandedId(expandedId === wf.id ? null : wf.id)}
          >
            <span style={{ color: statusColor(wf.status), fontSize: "var(--font-size-md)" }}>{statusIcon(wf.status)}</span>
            <div style={{ flex: 1 }}>
              <div style={{ color: "var(--color-text-primary)", fontSize: "var(--font-size-base)" }}>{wf.workflowName}</div>
              <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)" }}>
                {new Date(wf.startedAt).toLocaleString("es", { dateStyle: "short", timeStyle: "short" })}
                {wf.completedAt && ` → ${new Date(wf.completedAt).toLocaleTimeString("es", { timeStyle: "short" })}`}
              </div>
            </div>
            <span style={{ color: statusColor(wf.status), fontSize: "var(--font-size-sm)" }}>{wf.status}</span>
            <span style={{ color: "var(--color-text-muted)", fontSize: 10 }}>{expandedId === wf.id ? "▾" : "▸"}</span>
          </div>
          {/* Expanded: show step outputs */}
          {expandedId === wf.id && (
            <div style={{ marginTop: 8, paddingLeft: 28 }}>
              {wf.steps.map((step) => (
                <div key={step.stepId} style={{ marginBottom: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "var(--font-size-sm)" }}>
                    <span style={{ color: statusColor(step.status) }}>{statusIcon(step.status)}</span>
                    <span style={{ color: "var(--color-text-primary)" }}>{step.stepId}</span>
                  </div>
                  {step.output && step.output !== "approved" && step.output !== "auto-passed" && (
                    <div style={{
                      background: "rgba(0,0,0,0.25)", borderRadius: 4, padding: "6px 8px",
                      marginTop: 4, fontSize: "var(--font-size-xs)",
                      maxHeight: 200, overflowY: "auto", overflowX: "hidden",
                      fontFamily: "'JetBrains Mono', monospace",
                      whiteSpace: "pre-wrap", wordBreak: "break-word",
                      color: "var(--color-text-primary)", lineHeight: 1.4,
                    }}>
                      {step.output.slice(0, 3000)}
                    </div>
                  )}
                  {step.error && (
                    <div style={{ color: "var(--color-error)", fontSize: "var(--font-size-xs)", marginTop: 2 }}>
                      Error: {step.error}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ─── Inner Tab Button ─────────────────────────────────────

function InnerTabButton({
  label,
  active,
  onClick,
  count,
  highlight,
  theme,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  count?: number;
  highlight?: boolean;
  theme: ThemeId;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        background: "none",
        ...(active ? insetBrownStyle(theme) : {}),
        color: active ? "var(--color-text-primary)" : "var(--color-text-secondary)",
        fontFamily: "inherit",
        fontSize: "var(--font-size-sm)",
        padding: active ? "2px 8px" : "6px 10px",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        gap: 4,
        whiteSpace: "nowrap",
      }}
    >
      {label}
      {count !== undefined && count > 0 && (
        <span
          style={{
            background: highlight ? "var(--color-warning)" : "var(--color-text-muted)",
            color: "#f0e6c8",
            fontSize: "var(--font-size-xs)",
            borderRadius: 8,
            padding: "1px 5px",
          }}
        >
          {count}
        </span>
      )}
    </button>
  );
}

// ─── Helpers ─────────────────────────────────────────────

function statusColor(status: string): string {
  if (status === "completed") return "var(--color-success)";
  if (status === "running") return "var(--color-info)";
  if (status === "failed") return "var(--color-error)";
  if (status === "cancelled") return "var(--color-text-muted)";
  if (status === "paused") return "#b8860b";
  return "var(--color-text-muted)";
}

function statusIcon(status: string): string {
  if (status === "completed") return "✓";
  if (status === "running") return "◑";
  if (status === "failed") return "✗";
  if (status === "cancelled") return "⊘";
  if (status === "paused") return "□";
  return "○";
}

function triggerBadge(trigger: string): React.CSSProperties {
  const colors: Record<string, string> = {
    manual: "var(--color-success)",
    "on-commit": "var(--color-info)",
    "on-file-change": "var(--color-warning)",
    scheduled: "#6b4c8a",
  };
  return {
    fontSize: "var(--font-size-xs)",
    color: "#f0e6c8",
    background: colors[trigger] || "var(--color-text-muted)",
    borderRadius: 3,
    padding: "1px 5px",
    letterSpacing: 0.5,
  };
}

// ─── Styles ──────────────────────────────────────────────

const titleStyle: React.CSSProperties = {
  color: "var(--color-text-primary)",
  fontSize: 15,
  letterSpacing: 2,
  margin: 0,
  flexShrink: 0,
};

const innerTabBar: React.CSSProperties = {
  display: "flex",
  gap: 2,
  flexShrink: 0,
  borderBottom: "1px solid rgba(107,91,58,0.3)",
  paddingBottom: 4,
};

const tabContent: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
};

function cardStyle(theme: ThemeId): React.CSSProperties {
  return {
    padding: "10px 12px",
    background: "none",
    ...insetBeigeLightStyle(theme),
  };
}

const emptyText: React.CSSProperties = {
  color: "var(--color-text-muted)",
  fontSize: "var(--font-size-sm)",
  lineHeight: 1.6,
};

function launchBtnStyle(theme: ThemeId): React.CSSProperties {
  return {
    background: "none",
    ...buttonSquareBrownStyle(theme),
    color: "var(--color-success)",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    cursor: "pointer",
    padding: "2px 8px",
    whiteSpace: "nowrap",
    flexShrink: 0,
  };
}

function inputStyleFn(theme: ThemeId): React.CSSProperties {
  return {
    flex: 1,
    padding: "4px 8px",
    background: "none",
    ...insetStyle(theme),
    color: "var(--color-text-primary)",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    outline: "none",
  };
}

function executeBtn(theme: ThemeId): React.CSSProperties {
  return {
    background: "none",
    ...buttonSquareBrownStyle(theme),
    color: "var(--color-success)",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    cursor: "pointer",
    padding: "4px 16px",
  };
}
