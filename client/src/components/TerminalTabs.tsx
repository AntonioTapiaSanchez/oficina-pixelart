import { useEffect, useState } from "react";
import { useOfficeStore } from "../store";
import { XTerminal } from "./XTerminal";
import { panelStyle, insetStyle } from "../styles/themeStyles";
import "./rpg-chat.css";

export function TerminalTabs() {
  const theme = useOfficeStore((s) => s.theme);
  const terminals = useOfficeStore((s) => s.terminals);
  const activeTerminalId = useOfficeStore((s) => s.activeTerminalId);
  const setActiveTerminalId = useOfficeStore((s) => s.setActiveTerminalId);
  const removeTerminalTab = useOfficeStore((s) => s.removeTerminalTab);
  const projectPath = useOfficeStore((s) => s.projectPath);
  const [ptyAvailable, setPtyAvailable] = useState(true);

  const addTerminalTab = useOfficeStore((s) => s.addTerminalTab);
  const tabList = Object.values(terminals);
  const btnCls = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  // Check capabilities, restore existing server terminals, or auto-create first
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const capRes = await fetch("/api/terminal/capabilities");
        const cap = await capRes.json();
        if (cancelled) return;
        setPtyAvailable(cap.interactive);
        if (!cap.interactive || !projectPath) return;

        // Recover terminals that are still alive on the server
        const listRes = await fetch("/api/terminal/list");
        const listData = await listRes.json();
        const serverTerminals: Array<{ id: string; name: string; createdBy: string }> = listData.terminals || [];
        if (cancelled) return;

        const currentIds = new Set(Object.keys(terminals));
        let restored = 0;
        for (const t of serverTerminals) {
          if (!currentIds.has(t.id)) {
            addTerminalTab({ id: t.id, name: t.name, createdBy: t.createdBy, alive: true });
            restored++;
          }
        }

        // Auto-select first restored terminal if none active
        if (restored > 0 && !activeTerminalId && serverTerminals.length > 0) {
          setActiveTerminalId(serverTerminals[0].id);
        }

        // Only auto-create if no terminals exist anywhere
        if (serverTerminals.length === 0 && tabList.length === 0) {
          handleNewTerminal();
        }
      } catch {
        if (!cancelled) setPtyAvailable(false);
      }
    })();
    return () => { cancelled = true; };
  }, [projectPath]);

  const handleNewTerminal = async () => {
    try {
      const res = await fetch("/api/terminal/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: `Terminal ${tabList.length + 1}`, createdBy: "user" }),
      });
      const data = await res.json();
      if (data.error) console.error("[terminal]", data.error);
    } catch (err) {
      console.error("[terminal] Failed to create:", err);
    }
  };

  const handleCloseTerminal = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await fetch(`/api/terminal/${id}`, { method: "DELETE" });
    removeTerminalTab(id);
  };

  if (!ptyAvailable) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", ...panelStyle(theme) }}>
        <div style={{ color: "var(--color-text-muted)", textAlign: "center", padding: 20 }}>
          <div style={{ fontSize: "var(--font-size-lg)", marginBottom: 8 }}>Terminal interactiva no disponible</div>
          <div style={{ fontSize: "var(--font-size-sm)" }}>node-pty no esta instalado. Usa el chat para ejecutar comandos.</div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", ...panelStyle(theme) }}>
      {/* Tab bar */}
      <div style={{
        display: "flex", alignItems: "center", gap: 4,
        padding: "4px 8px", borderBottom: "1px solid var(--color-border-default)",
        flexShrink: 0, overflowX: "auto",
      }}>
        {tabList.map((tab) => (
          <div key={tab.id} style={{ display: "flex", alignItems: "center" }}>
            <button
              className={btnCls}
              onClick={() => setActiveTerminalId(tab.id)}
              style={{
                fontSize: "var(--font-size-sm)",
                padding: "2px 8px",
                opacity: activeTerminalId === tab.id ? 1 : 0.6,
                borderBottom: activeTerminalId === tab.id ? "2px solid var(--color-accent)" : "2px solid transparent",
              }}
            >
              {tab.alive ? "●" : "○"} {tab.name}
            </button>
            <button
              onClick={(e) => handleCloseTerminal(tab.id, e)}
              style={{
                background: "none", border: "none", color: "var(--color-text-muted)",
                cursor: "pointer", fontSize: 11, padding: "0 4px", lineHeight: 1,
              }}
              title="Cerrar terminal"
            >
              x
            </button>
          </div>
        ))}
        <button
          className={btnCls}
          onClick={handleNewTerminal}
          style={{ fontSize: "var(--font-size-sm)", padding: "2px 8px" }}
          title="Nueva terminal"
        >
          +
        </button>
      </div>

      {/* Terminal content */}
      <div style={{ flex: 1, position: "relative", ...insetStyle(theme) }}>
        {tabList.map((tab) => (
          <div
            key={tab.id}
            style={{
              position: "absolute", inset: 0,
              display: activeTerminalId === tab.id ? "block" : "none",
            }}
          >
            <XTerminal terminalId={tab.id} active={activeTerminalId === tab.id} />
          </div>
        ))}
        {tabList.length === 0 && (
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            height: "100%", color: "var(--color-text-muted)",
          }}>
            No hay terminales activas
          </div>
        )}
      </div>
    </div>
  );
}
