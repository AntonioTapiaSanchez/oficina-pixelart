import { useEffect, useState } from "react";
import { useOfficeStore } from "../store";
import { AsanaDashboard } from "./AsanaDashboard";
import { AsanaTaskDetail } from "./AsanaTaskDetail";
import { AsanaLog } from "./AsanaLog";
import { LayoutDashboard, FileText, History } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { ThemeId } from "../styles/themeStyles";

export function AsanaPanel() {
  const activeView = useOfficeStore((s) => s.asanaActiveView);
  const setView = useOfficeStore((s) => s.setAsanaActiveView);
  const asanaData = useOfficeStore((s) => s.asanaData);
  const report = useOfficeStore((s) => s.asanaLastReport);
  const selectedTask = useOfficeStore((s) => s.asanaSelectedTask);
  const theme = useOfficeStore((s) => s.theme) as ThemeId;
  const [asanaAvailable, setAsanaAvailable] = useState<boolean | null>(null);

  // Check if Asana API is available (token configured)
  useEffect(() => {
    if (asanaData || report) { setAsanaAvailable(true); return; }
    fetch("/api/asana/projects")
      .then(r => { setAsanaAvailable(r.ok); })
      .catch(() => setAsanaAvailable(false));
  }, []);

  // Empty state — only when no token
  if (!asanaData && !report && asanaAvailable === false) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", padding: 24, color: "var(--color-text-muted)" }}>
        <LayoutDashboard size={48} strokeWidth={1} style={{ marginBottom: 12 }} />
        <p style={{ fontSize: "var(--font-size-base)", margin: 0, color: "var(--color-text-secondary)", fontFamily: "var(--font-family)" }}>Configura ASANA_ACCESS_TOKEN para conectar</p>
        <p style={{ fontSize: "var(--font-size-sm)", margin: "8px 0 0", maxWidth: 320, textAlign: "center", lineHeight: 1.5, fontFamily: "var(--font-family)" }}>
          Agrega la variable de entorno y reinicia la app.
        </p>
      </div>
    );
  }

  // Backward compat: markdown-only report
  if (!asanaData && report) {
    return (
      <div style={{ flex: 1, overflow: "auto", padding: 16, fontSize: "var(--font-size-sm)", lineHeight: 1.6, color: "var(--color-text-primary)", fontFamily: "var(--font-family)" }}>
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{report}</ReactMarkdown>
      </div>
    );
  }

  // Build tabs dynamically — "Detalle" only shows when a task is selected
  const tabs: Array<{ id: "dashboard" | "detail" | "log"; icon: React.ReactNode; label: string }> = [
    { id: "dashboard", icon: <LayoutDashboard size={12} />, label: "Tablero" },
    { id: "log", icon: <History size={12} />, label: "Registro" },
  ];
  if (selectedTask) {
    tabs.splice(1, 0, { id: "detail", icon: <FileText size={12} />, label: "Detalle" });
  }

  // If detail tab is active but no task selected, fall back to dashboard
  const currentView = (activeView === "detail" && !selectedTask) ? "dashboard" : activeView;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Tab bar */}
      <div style={{ display: "flex", gap: 0, borderBottom: "1px solid var(--color-border-subtle)", flexShrink: 0 }}>
        {tabs.map(v => (
          <button
            key={v.id}
            onClick={() => setView(v.id)}
            style={{
              padding: "8px 16px",
              background: currentView === v.id ? "var(--color-bg-element)" : "transparent",
              borderTop: "none", borderLeft: "none", borderRight: "none",
              borderBottom: currentView === v.id ? "2px solid var(--color-accent)" : "2px solid transparent",
              color: currentView === v.id ? "var(--color-text-primary)" : "var(--color-text-muted)",
              cursor: "pointer", fontSize: "var(--font-size-xs)", fontFamily: "var(--font-family)",
              display: "flex", alignItems: "center", gap: 4,
            }}
          >
            {v.icon} {v.label}
          </button>
        ))}
      </div>
      {/* Content */}
      <div style={{ flex: 1, overflow: "hidden" }}>
        {currentView === "dashboard" && <AsanaDashboard />}
        {currentView === "detail" && <AsanaTaskDetail />}
        {currentView === "log" && <AsanaLog />}
      </div>
    </div>
  );
}
