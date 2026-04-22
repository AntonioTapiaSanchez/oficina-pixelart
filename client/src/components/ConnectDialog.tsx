import "./rpg-chat.css";
import { useState, useEffect, useRef } from "react";
import { useOfficeStore } from "../store";
import { panelStyle, insetBeigeLightStyle, insetStyle } from "../styles/themeStyles";
import type { ThemeId } from "../styles/themeStyles";

// Remote access: not localhost = device connecting via tunnel
const isRemote = (() => {
  const h = window.location.hostname;
  return h !== "localhost" && h !== "127.0.0.1" && h !== "0.0.0.0";
})();

interface DiscoveredProject {
  name: string;
  path: string;
  agentCount: number;
}

export function ConnectDialog() {
  const [projects, setProjects] = useState<DiscoveredProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const setProject = useOfficeStore((s) => s.setProject);
  const hiddenProjects = useOfficeStore((s) => s.hiddenProjects);
  const hideProject = useOfficeStore((s) => s.hideProject);
  const unhideProject = useOfficeStore((s) => s.unhideProject);
  const recentProjects = useOfficeStore((s) => s.recentProjects);
  const removeRecentProject = useOfficeStore((s) => s.removeRecentProject);
  const theme = useOfficeStore((s) => s.theme);
  const folderRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(`/api/discover`)
      .then((r) => r.json())
      .then((data) => {
        setProjects(data.projects || []);
        setLoading(false);
      })
      .catch(() => {
        setLoading(false);
      });
  }, []);

  const connectByName = async (folderName: string) => {
    setError("");
    setConnecting(true);
    try {
      const res = await fetch(`/api/resolve-folder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderName }),
      });
      const data = await res.json();
      if (data.path) {
        await connect(data.path);
      } else {
        setError(`No se encontro "${folderName}" en las carpetas de desarrollo`);
        setConnecting(false);
      }
    } catch {
      setError("Error buscando la carpeta");
      setConnecting(false);
    }
  };

  const pickFolder = async () => {
    setError("");
    setConnecting(true);
    try {
      // Try Tauri native dialog first (when running as desktop app)
      if (window.__TAURI_INTERNALS__) {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const selected = await open({ directory: true, title: "Selecciona el proyecto" });
        if (selected) {
          await connect(selected as string);
        } else {
          setConnecting(false);
        }
        return;
      }
      // Fallback: server-side dialog (when running in browser)
      const res = await fetch(`/api/pick-folder`, { method: "POST" });
      const data = await res.json();
      if (data.path) {
        await connect(data.path);
      } else {
        setConnecting(false);
      }
    } catch {
      setError("Error abriendo el explorador");
      setConnecting(false);
    }
  };

  const connect = async (path: string) => {
    setError("");
    setConnecting(true);
    try {
      const res = await fetch(`/api/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Error al conectar");
        setConnecting(false);
        return;
      }
      setProject(data.projectName, path, data.agents, { directorConfig: data.directorConfig, agentPersonalities: data.agentPersonalities });
    } catch {
      setError("No se pudo conectar al servidor");
      setConnecting(false);
    }
  };

  return (
    <div style={containerStyle(theme)}>
      <div style={cardStyle(theme)}>
        <h1 style={title}>OFICINA PIXELART</h1>
        <p style={subtitle}>Selecciona un proyecto</p>

        {loading ? (
          <p style={loadingText}>Buscando proyectos con agentes...</p>
        ) : projects.length > 0 ? (
          <div style={projectList}>
            {projects.filter((p) => !hiddenProjects.includes(p.path)).map((p) => (
              <div key={p.path} style={{ position: "relative" }}>
                <button
                  onClick={() => connect(p.path)}
                  disabled={connecting}
                  style={projectBtnStyle(theme)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={projectName}>{p.name}</span>
                    <span style={agentBadgeStyle(theme)}>{p.agentCount} agentes</span>
                  </div>
                  <p style={projectPath}>{p.path}</p>
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); hideProject(p.path); }}
                  style={{
                    position: "absolute", top: 4, right: 4,
                    background: "none", border: "none", cursor: "pointer",
                    color: "var(--color-accent)", fontSize: "var(--font-size-md)",
                    padding: "2px 6px", opacity: 0.6,
                  }}
                  title="Ocultar proyecto"
                >
                  ✗
                </button>
              </div>
            ))}
            {(() => {
              const hidden = projects.filter((p) => hiddenProjects.includes(p.path));
              return hidden.length > 0 ? (
                <>
                  <button
                    onClick={() => setShowHidden(!showHidden)}
                    style={{ background: "none", border: "none", cursor: "pointer",
                      color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)",
                      padding: "8px 0", opacity: 0.7 }}
                  >
                    {showHidden ? "\u25BC" : "\u25B6"} {hidden.length} proyecto(s) oculto(s)
                  </button>
                  {showHidden && hidden.map((p) => (
                    <div key={p.path} style={{ position: "relative", opacity: 0.5 }}>
                      <button
                        onClick={() => connect(p.path)}
                        disabled={connecting}
                        style={projectBtnStyle(theme)}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <span style={projectName}>{p.name}</span>
                          <span style={agentBadgeStyle(theme)}>{p.agentCount} agentes</span>
                        </div>
                        <p style={projectPath}>{p.path}</p>
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); unhideProject(p.path); }}
                        style={{
                          position: "absolute", top: 4, right: 4,
                          background: "none", border: "none", cursor: "pointer",
                          color: "var(--color-accent)", fontSize: "var(--font-size-sm)",
                          padding: "2px 6px",
                        }}
                        title="Mostrar proyecto"
                      >
                        RESTAURAR
                      </button>
                    </div>
                  ))}
                </>
              ) : null;
            })()}
          </div>
        ) : (
          <p style={emptyText}>
            No se encontraron proyectos con agentes (.claude/agents/)
          </p>
        )}

        {/* Recent projects not in discovered list */}
        {(() => {
          const discoveredPaths = new Set(projects.map((p) => p.path));
          const onlyRecent = recentProjects.filter((r) => !discoveredPaths.has(r.path) && !hiddenProjects.includes(r.path));
          return onlyRecent.length > 0 ? (
            <>
              <div style={divider} />
              <p style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", marginBottom: 8, alignSelf: "flex-start" }}>Recientes</p>
              <div style={projectList}>
                {onlyRecent.map((r) => (
                  <div key={r.path} style={{ position: "relative" }}>
                    <button
                      onClick={() => connect(r.path)}
                      disabled={connecting}
                      style={projectBtnStyle(theme)}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={projectName}>{r.name}</span>
                      </div>
                      <p style={projectPath}>{r.path}</p>
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); removeRecentProject(r.path); }}
                      style={{
                        position: "absolute", top: 4, right: 4,
                        background: "none", border: "none", cursor: "pointer",
                        color: "var(--color-accent)", fontSize: "var(--font-size-md)",
                        padding: "2px 6px", opacity: 0.6,
                      }}
                      title="Quitar de recientes"
                    >
                      ✗
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : null;
        })()}

        {/* Browse folder — hidden for remote users (can't browse host filesystem) */}
        {!isRemote && (
          <>
            <div style={divider} />
            <button onClick={pickFolder} className={theme === 'pixelart' ? 'rpg-btn-beige' : 'dm-btn'} style={browseBtn} disabled={connecting}>
              Buscar otra carpeta...
            </button>
          </>
        )}

        {error && <p style={errorText}>{error}</p>}
        {connecting && <p style={loadingText}>Conectando...</p>}
      </div>
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────

function containerStyle(theme: ThemeId): React.CSSProperties {
  return {
    display: "flex", flexDirection: "column", alignItems: "center",
    justifyContent: "center", height: "100vh",
    background: "var(--color-bg-base)",
  };
}

function cardStyle(theme: ThemeId): React.CSSProperties {
  return {
    padding: 32, width: 480, maxWidth: "90vw",
    display: "flex", flexDirection: "column", alignItems: "center",
    ...panelStyle(theme),
  };
}

const title: React.CSSProperties = { color: "var(--color-text-primary)", fontSize: 18, marginBottom: 4 };
const subtitle: React.CSSProperties = { color: "var(--color-accent)", fontSize: "var(--font-size-base)", marginBottom: 24 };
const loadingText: React.CSSProperties = { color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", animation: "pulse 1.5s infinite" };
const emptyText: React.CSSProperties = { color: "var(--color-text-secondary)", fontSize: "var(--font-size-sm)", textAlign: "center" };

const projectList: React.CSSProperties = {
  display: "flex", flexDirection: "column", gap: 8, width: "100%",
};

function projectBtnStyle(theme: ThemeId): React.CSSProperties {
  return {
    padding: "12px 16px", cursor: "pointer", fontFamily: "inherit",
    textAlign: "left", width: "100%", transition: "transform 0.1s",
    background: "none",
    ...insetBeigeLightStyle(theme),
  };
}

const projectName: React.CSSProperties = { color: "var(--color-text-primary)", fontSize: "var(--font-size-md)" };
function agentBadgeStyle(theme: ThemeId): React.CSSProperties {
  return {
    color: "var(--color-accent)", fontSize: "var(--font-size-sm)",
    padding: "2px 8px",
    ...insetStyle(theme),
  };
}
const projectPath: React.CSSProperties = { color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", marginTop: 4 };

const divider: React.CSSProperties = {
  height: 1, background: "var(--color-border-subtle)", width: "100%", margin: "16px 0",
};

const browseBtn: React.CSSProperties = {
  fontSize: "var(--font-size-base)", width: "100%", padding: "10px 20px",
};

const errorText: React.CSSProperties = { color: "var(--color-accent)", fontSize: "var(--font-size-sm)", marginTop: 8 };
