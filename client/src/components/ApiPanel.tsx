import { useEffect, useState } from "react";
import { useOfficeStore } from "../store";
import { ApiCollectionTree } from "./ApiCollectionTree";
import { ApiRequestEditor } from "./ApiRequestEditor";
import { ApiTabBar } from "./ApiTabBar";
import { panelStyle } from "../styles/themeStyles";
import { Download, Upload } from "lucide-react";

export function ApiPanel() {
  const theme = useOfficeStore((s) => s.theme);
  const setCollections = useOfficeStore((s) => s.setApiCollections);
  const setEnvironments = useOfficeStore((s) => s.setApiEnvironments);
  const setSnapshots = useOfficeStore((s) => s.setApiSavedSnapshots);
  const setLoading = useOfficeStore((s) => s.setApiLoading);
  const tabs = useOfficeStore((s) => s.apiTabs);
  const activeTabId = useOfficeStore((s) => s.apiActiveTabId);
  const loading = useOfficeStore((s) => s.apiLoading);

  const activeTab = tabs.find((t) => t.id === activeTabId) || null;
  const [configured, setConfigured] = useState(true);

  useEffect(() => {
    fetch("/api/postman/status")
      .then((r) => r.json())
      .then((d) => {
        setConfigured(d.configured);
        if (!d.configured) return;
        setLoading(true);
        return Promise.all([
          fetch("/api/postman/collections").then((r) => r.json()),
          fetch("/api/postman/environments").then((r) => r.json()),
          fetch("/api/postman/snapshots").then((r) => r.json()),
        ]);
      })
      .then((results) => {
        if (!results) return;
        const [colData, envData, snapData] = results;
        setCollections(colData.collections || []);
        setEnvironments(envData.environments || []);
        setSnapshots(snapData.snapshots || []);
      })
      .catch((err) => console.error("[api-panel]", err))
      .finally(() => setLoading(false));
  }, []);

  if (!configured) {
    return (
      <div
        style={{
          ...panelStyle(theme),
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
        }}
      >
        <div style={{ color: "var(--color-text-muted)", textAlign: "center" }}>
          <div style={{ fontSize: "var(--font-size-lg)", marginBottom: 8 }}>
            POSTMAN_API_KEY no configurada
          </div>
          <div style={{ fontSize: "var(--font-size-sm)" }}>
            Agrega la variable de entorno para conectar con Postman
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", height: "100%", overflow: "hidden", ...panelStyle(theme) }}>
      {/* Left pane — sidebar */}
      <div style={{
        width: 240, minWidth: 200, flexShrink: 0,
        borderRight: "1px solid var(--color-border-default)",
        display: "flex", flexDirection: "column", overflow: "hidden",
      }}>
        <ApiCollectionTree />
        {/* Snapshot import/export */}
        <div style={{ display: "flex", gap: 4, padding: "4px 8px", borderTop: "1px solid var(--color-border-default)", flexShrink: 0 }}>
          <button
            className={theme === "pixelart" ? "rpg-btn-beige" : "dm-btn"}
            onClick={async () => {
              const res = await fetch("/api/postman/snapshots/export");
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = "api-snapshots.json";
              a.click();
              URL.revokeObjectURL(url);
            }}
            style={{ flex: 1, padding: "2px 6px", fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}
            title="Exportar snapshots"
          >
            <Download size={12} /> Exportar
          </button>
          <button
            className={theme === "pixelart" ? "rpg-btn-beige" : "dm-btn"}
            onClick={() => {
              const input = document.createElement("input");
              input.type = "file";
              input.accept = ".json";
              input.onchange = async (e) => {
                const file = (e.target as HTMLInputElement).files?.[0];
                if (!file) return;
                try {
                  const text = await file.text();
                  const data = JSON.parse(text);
                  const res = await fetch("/api/postman/snapshots/import", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(data),
                  });
                  const result = await res.json();
                  alert(`Importado: ${result.added} nuevos, ${result.updated} actualizados, ${result.skipped} omitidos`);
                  const snapRes = await fetch("/api/postman/snapshots");
                  const snapData = await snapRes.json();
                  setSnapshots(snapData.snapshots || []);
                } catch (err) {
                  console.error("[snapshots] import error", err);
                }
              };
              input.click();
            }}
            style={{ flex: 1, padding: "2px 6px", fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}
            title="Importar snapshots"
          >
            <Upload size={12} /> Importar
          </button>
        </div>
      </div>
      {/* Right pane — tabs + editor */}
      <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <ApiTabBar />
        {activeTab ? (
          <ApiRequestEditor tab={activeTab} />
        ) : (
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            height: "100%", color: "var(--color-text-muted)",
          }}>
            {loading ? "Cargando colecciones..." : "Selecciona un request de la coleccion"}
          </div>
        )}
      </div>
    </div>
  );
}
