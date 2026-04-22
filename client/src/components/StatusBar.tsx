import "./rpg-chat.css";
import { useOfficeStore } from "../store";
import { panelBeigeStyle } from "../styles/themeStyles";
import { GitBranch } from "lucide-react";

export function StatusBar() {
  const agents = useOfficeStore((s) => s.agents);
  const currentBranch = useOfficeStore((s) => s.currentBranch);
  const setActiveSidebarSection = useOfficeStore((s) => s.setActiveSidebarSection);
  const theme = useOfficeStore((s) => s.theme);

  let idle = 0, working = 0, done = 0, failed = 0, waiting = 0;
  for (const agent of Object.values(agents)) {
    if (agent.state === "idle" || agent.state === "walking") idle++;
    else if (agent.state === "working") working++;
    else if (agent.state === "waiting_input") waiting++;
    else if (agent.state === "done") done++;
    else if (agent.state === "failed") failed++;
  }

  const total = Object.keys(agents).length;

  return (
    <div
      style={{
        height: 28,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 8px",
        fontSize: "var(--font-size-xs)",
        color: "var(--color-text-primary)",
        overflow: "hidden",
        flexShrink: 0,
        gap: 8,
        ...panelBeigeStyle(theme),
      }}
    >
      <div style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {currentBranch && (
          <button
            onClick={() => setActiveSidebarSection("git")}
            style={{
              background: "none",
              border: "none",
              color: "var(--color-text-muted)",
              fontSize: "var(--font-size-xs)",
              cursor: "pointer",
              padding: 0,
              fontFamily: "var(--font-family)",
              display: "inline-flex",
              alignItems: "center",
              maxWidth: "100%",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            <GitBranch size={11} style={{ marginRight: 3, flexShrink: 0 }} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{currentBranch}</span>
          </button>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, whiteSpace: "nowrap" }}>
        <span>{total} agentes</span>
        <span style={{ color: "var(--color-text-muted)" }}>{idle} idle</span>
        <span style={{ color: "var(--color-info)" }}>{working} working</span>
        {waiting > 0 && <span style={{ color: "var(--color-warning)" }}>{waiting} esp</span>}
        <span style={{ color: "var(--color-success)" }}>{done} done</span>
        {failed > 0 && <span style={{ color: "var(--color-error)" }}>{failed} fail</span>}
      </div>
    </div>
  );
}
