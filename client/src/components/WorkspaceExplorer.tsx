import { useState, useEffect, useCallback, type CSSProperties } from "react";
import { ArtifactViewer, type WorkspaceArtifact } from "./ArtifactRenderers";

// ─── Types ───────────────────────────────────────────────

interface WorkspaceExplorerProps {
  agentType: string;
}

interface SectionMeta {
  id: string;
  label: string;
}

interface WorkspaceMeta {
  agentType: string;
  sections: SectionMeta[];
}

interface SectionStats {
  [sectionId: string]: number;
}

interface FileEntry {
  fileName: string;
  date: string;
}

// ─── Helpers ─────────────────────────────────────────────

const BASE = `/api/workspace`;

function timeAgo(dateString: string): string {
  try {
    const now = Date.now();
    const then = new Date(dateString).getTime();
    const diffMs = now - then;
    if (diffMs < 0) return "ahora";

    const seconds = Math.floor(diffMs / 1000);
    if (seconds < 60) return "hace unos segundos";

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `hace ${minutes}m`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `hace ${hours}h`;

    const days = Math.floor(hours / 24);
    if (days < 30) return `hace ${days}d`;

    const months = Math.floor(days / 30);
    if (months < 12) return `hace ${months}mes${months > 1 ? "es" : ""}`;

    const years = Math.floor(months / 12);
    return `hace ${years}a`;
  } catch {
    return dateString;
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json() as Promise<T>;
}

// ─── Styles ──────────────────────────────────────────────

const s = {
  container: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    fontFamily: "inherit",
    color: "var(--color-text-primary)",
    overflow: "hidden",
  } satisfies CSSProperties,

  header: {
    fontSize: "var(--font-size-md, 14px)",
    fontWeight: "var(--font-weight-semibold, 600)" as never,
    color: "var(--color-accent)",
    textTransform: "uppercase" as const,
    letterSpacing: "0.06em",
    padding: "12px 16px 8px",
    borderBottom: "1px solid var(--color-border-subtle)",
  } satisfies CSSProperties,

  tabBar: {
    display: "flex",
    flexWrap: "wrap" as const,
    gap: 4,
    padding: "8px 16px",
    borderBottom: "1px solid var(--color-border-subtle)",
    alignItems: "center",
  } satisfies CSSProperties,

  tab: (active: boolean): CSSProperties => ({
    padding: "4px 10px",
    fontSize: "var(--font-size-xs, 11px)",
    fontFamily: "inherit",
    fontWeight: "var(--font-weight-medium, 500)" as never,
    borderRadius: 4,
    border: "1px solid",
    borderColor: active ? "var(--color-accent)" : "var(--color-border-subtle)",
    background: active ? "rgba(45, 212, 191, 0.12)" : "transparent",
    color: active ? "var(--color-accent)" : "var(--color-text-secondary)",
    cursor: "pointer",
    transition: "all 0.15s",
  }),

  addBtn: {
    padding: "4px 10px",
    fontSize: "var(--font-size-xs, 11px)",
    fontFamily: "inherit",
    fontWeight: "var(--font-weight-medium, 500)" as never,
    borderRadius: 4,
    border: "1px dashed var(--color-border-subtle)",
    background: "transparent",
    color: "var(--color-text-muted)",
    cursor: "pointer",
    transition: "all 0.15s",
  } satisfies CSSProperties,

  fileList: {
    flex: 1,
    overflowY: "auto" as const,
    padding: "8px 0",
  } satisfies CSSProperties,

  fileRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 16px",
    cursor: "pointer",
    transition: "background 0.12s",
    borderBottom: "1px solid var(--color-border-subtle)",
  } satisfies CSSProperties,

  fileName: {
    flex: 1,
    fontSize: "var(--font-size-sm, 12px)",
    color: "var(--color-text-primary)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  } satisfies CSSProperties,

  fileDate: {
    fontSize: "var(--font-size-xs, 11px)",
    color: "var(--color-text-muted)",
    whiteSpace: "nowrap" as const,
    flexShrink: 0,
  } satisfies CSSProperties,

  backBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "6px 12px",
    margin: "8px 16px",
    fontSize: "var(--font-size-xs, 11px)",
    fontFamily: "inherit",
    fontWeight: "var(--font-weight-medium, 500)" as never,
    borderRadius: 4,
    border: "1px solid var(--color-border-subtle)",
    background: "var(--color-bg-element)",
    color: "var(--color-text-secondary)",
    cursor: "pointer",
  } satisfies CSSProperties,

  empty: {
    padding: "24px 16px",
    textAlign: "center" as const,
    fontSize: "var(--font-size-sm, 12px)",
    color: "var(--color-text-muted)",
  } satisfies CSSProperties,

  loading: {
    padding: "24px 16px",
    textAlign: "center" as const,
    fontSize: "var(--font-size-sm, 12px)",
    color: "var(--color-text-muted)",
  } satisfies CSSProperties,

  error: {
    padding: "24px 16px",
    textAlign: "center" as const,
    fontSize: "var(--font-size-sm, 12px)",
    color: "var(--color-error)",
  } satisfies CSSProperties,

  artifactWrapper: {
    flex: 1,
    overflowY: "auto" as const,
    padding: "0 16px 16px",
  } satisfies CSSProperties,
} as const;

// ─── Component ───────────────────────────────────────────

export function WorkspaceExplorer({ agentType }: WorkspaceExplorerProps) {
  // State
  const [meta, setMeta] = useState<WorkspaceMeta | null>(null);
  const [stats, setStats] = useState<SectionStats>({});
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [artifact, setArtifact] = useState<WorkspaceArtifact | null>(null);
  const [loading, setLoading] = useState(true);
  const [filesLoading, setFilesLoading] = useState(false);
  const [artifactLoading, setArtifactLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  // Fetch meta + stats on mount
  useEffect(() => {
    let cancelled = false;

    async function init() {
      setLoading(true);
      setError(null);
      setNotFound(false);

      try {
        const [metaData, statsRes] = await Promise.all([
          fetchJson<WorkspaceMeta>(`${BASE}/${agentType}`),
          fetchJson<{ stats: SectionStats }>(`${BASE}/${agentType}/_stats`),
        ]);

        if (cancelled) return;
        setMeta(metaData);
        setStats(statsRes.stats ?? {});

        // Auto-select first section
        if (metaData.sections.length > 0) {
          setActiveSection(metaData.sections[0].id);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof Error && err.message === "404") {
          setNotFound(true);
        } else {
          setError("Error cargando espacio de trabajo");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    init();
    return () => { cancelled = true; };
  }, [agentType]);

  // Fetch files when section changes
  useEffect(() => {
    if (!activeSection) return;
    let cancelled = false;

    async function loadFiles() {
      setFilesLoading(true);
      setFiles([]);
      setArtifact(null);

      try {
        const res = await fetchJson<{ files: FileEntry[] }>(
          `${BASE}/${agentType}/${activeSection}`,
        );
        if (cancelled) return;
        const data = res.files ?? [];
        // Sort newest first
        data.sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
        );
        setFiles(data);
      } catch {
        if (!cancelled) setFiles([]);
      } finally {
        if (!cancelled) setFilesLoading(false);
      }
    }

    loadFiles();
    return () => { cancelled = true; };
  }, [agentType, activeSection]);

  // Open artifact
  const openArtifact = useCallback(
    async (fileName: string) => {
      if (!activeSection) return;
      setArtifactLoading(true);
      try {
        const data = await fetchJson<WorkspaceArtifact>(
          `${BASE}/${agentType}/${activeSection}/${fileName}`,
        );
        setArtifact(data);
      } catch {
        setArtifact(null);
      } finally {
        setArtifactLoading(false);
      }
    },
    [agentType, activeSection],
  );

  // Add section
  const addSection = useCallback(async () => {
    const id = prompt("ID de la seccion (ej: notas):");
    if (!id) return;
    const label = prompt("Label de la seccion (ej: Notas):");
    if (!label) return;

    try {
      const res = await fetch(`${BASE}/${agentType}/_sections`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: id.trim(), label: label.trim() }),
      });
      if (!res.ok) throw new Error(`${res.status}`);

      // Refresh meta + stats
      const [metaData, statsRes] = await Promise.all([
        fetchJson<WorkspaceMeta>(`${BASE}/${agentType}`),
        fetchJson<{ stats: SectionStats }>(`${BASE}/${agentType}/_stats`),
      ]);
      setMeta(metaData);
      setStats(statsRes.stats ?? {});
      setActiveSection(id.trim());
    } catch {
      // silently ignore
    }
  }, [agentType]);

  // ─── Render ────────────────────────────────────────────

  if (loading) {
    return (
      <div style={s.container}>
        <div style={s.header}>Espacio de Trabajo</div>
        <div style={s.loading}>Cargando...</div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div style={s.container}>
        <div style={s.header}>Espacio de Trabajo</div>
        <div style={s.empty}>Sin espacio de trabajo</div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={s.container}>
        <div style={s.header}>Espacio de Trabajo</div>
        <div style={s.error}>{error}</div>
      </div>
    );
  }

  const sections = meta?.sections ?? [];

  return (
    <div style={s.container}>
      {/* Title */}
      <div style={s.header}>Espacio de Trabajo</div>

      {/* Section tabs */}
      <div style={s.tabBar}>
        {sections.map((sec) => (
          <button
            key={sec.id}
            style={s.tab(activeSection === sec.id)}
            onClick={() => setActiveSection(sec.id)}
          >
            {sec.label} ({stats[sec.id] ?? 0})
          </button>
        ))}
        <button style={s.addBtn} onClick={addSection}>
          + Nueva seccion
        </button>
      </div>

      {/* Artifact detail view */}
      {artifact ? (
        <>
          <button style={s.backBtn} onClick={() => setArtifact(null)}>
            ← Volver
          </button>
          <div style={s.artifactWrapper}>
            <ArtifactViewer artifact={artifact} />
          </div>
        </>
      ) : artifactLoading ? (
        <div style={s.loading}>Cargando artefacto...</div>
      ) : (
        /* File list */
        <div style={s.fileList}>
          {filesLoading ? (
            <div style={s.loading}>Cargando archivos...</div>
          ) : files.length === 0 ? (
            <div style={s.empty}>Sin artefactos en esta seccion</div>
          ) : (
            files.map((file) => (
              <div
                key={file.fileName}
                style={s.fileRow}
                onClick={() => openArtifact(file.fileName)}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLDivElement).style.background =
                    "var(--color-bg-element)";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLDivElement).style.background =
                    "transparent";
                }}
              >
                <span style={{ color: "var(--color-accent)", flexShrink: 0 }}>
                  ▶
                </span>
                <span style={s.fileName}>{file.fileName}</span>
                <span style={s.fileDate}>{timeAgo(file.date)}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
