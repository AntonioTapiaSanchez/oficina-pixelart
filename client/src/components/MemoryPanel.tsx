import { useState, useEffect } from "react";
import { useOfficeStore } from "../store";
import type { MemoryFile, MemoryCategory } from "@oficina/shared";
import { LearningReview } from "./LearningReview";
import { ClipboardList, Scale, Settings, Bot, type LucideIcon } from "lucide-react";

// ─── Category Icons ──────────────────────────────────────

const CATEGORY_ICON: Record<MemoryCategory, LucideIcon> = {
  project: ClipboardList,
  decisions: Scale,
  preferences: Settings,
  agent: Bot,
};

const CATEGORY_LABEL: Record<MemoryCategory, string> = {
  project: "Proyecto",
  decisions: "Decisiones",
  preferences: "Preferencias",
  agent: "Agentes",
};

// ─── MemoryPanel ─────────────────────────────────────────

export function MemoryPanel() {
  const memoryFiles = useOfficeStore((s) => s.memoryFiles);
  const setMemoryFiles = useOfficeStore((s) => s.setMemoryFiles);

  const [activeTab, setActiveTab] = useState<"archivos" | "aprendizajes">("archivos");
  const [selectedFile, setSelectedFile] = useState<MemoryFile | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editContent, setEditContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Fetch files on mount
  useEffect(() => {
    fetch(`/api/memory`)
      .then((r) => r.json())
      .then((data) => {
        setMemoryFiles(data.files ?? []);
      })
      .catch(() => {});
  }, [setMemoryFiles]);

  // When files list changes, update selected file if it changed
  useEffect(() => {
    if (selectedFile) {
      const updated = memoryFiles.find((f) => f.filename === selectedFile.filename);
      if (updated) setSelectedFile(updated);
    }
  }, [memoryFiles]);

  const handleSelectFile = (file: MemoryFile) => {
    setSelectedFile(file);
    setEditMode(false);
    setSaveError(null);
  };

  const handleEdit = () => {
    if (!selectedFile) return;
    setEditContent(selectedFile.content);
    setEditMode(true);
    setSaveError(null);
  };

  const handleCancelEdit = () => {
    setEditMode(false);
    setSaveError(null);
  };

  const handleSave = async () => {
    if (!selectedFile) return;
    setSaving(true);
    setSaveError(null);
    // Encode "/" as "--" in URL param
    const urlFilename = selectedFile.filename.replace(/\//g, "--");
    try {
      const res = await fetch(`/api/memory/${urlFilename}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: editContent }),
      });
      if (!res.ok) {
        const err = await res.json();
        setSaveError(err.error ?? "Error al guardar");
      } else {
        const data = await res.json();
        if (data.file) {
          // Update local file list with server response
          setMemoryFiles(
            memoryFiles.map((f) =>
              f.filename === selectedFile.filename ? data.file : f
            )
          );
          setSelectedFile(data.file);
        } else {
          // Fallback: update locally
          const updated = { ...selectedFile, content: editContent, updatedAt: new Date().toISOString() };
          setMemoryFiles(
            memoryFiles.map((f) =>
              f.filename === selectedFile.filename ? updated : f
            )
          );
          setSelectedFile(updated);
        }
        setEditMode(false);
      }
    } catch {
      setSaveError("Error de conexion");
    } finally {
      setSaving(false);
    }
  };

  // Group files by category
  const grouped = memoryFiles.reduce<Record<MemoryCategory, MemoryFile[]>>(
    (acc, f) => {
      if (!acc[f.category]) acc[f.category] = [];
      acc[f.category].push(f);
      return acc;
    },
    { project: [], decisions: [], preferences: [], agent: [] }
  );

  return (
    <div style={panelRoot}>
      {/* Inner tab bar */}
      <div style={innerTabBar}>
        <button
          style={innerTab(activeTab === "archivos")}
          onClick={() => setActiveTab("archivos")}
        >
          Archivos
        </button>
        <button
          style={innerTab(activeTab === "aprendizajes")}
          onClick={() => setActiveTab("aprendizajes")}
        >
          Aprendizajes
        </button>
      </div>

      {activeTab === "archivos" ? (
        <div style={filesLayout}>
          {/* Sidebar */}
          <div style={sidebar}>
            {(Object.keys(grouped) as MemoryCategory[]).map((cat) => {
              const files = grouped[cat];
              if (files.length === 0) return null;
              return (
                <div key={cat} style={{ marginBottom: 12 }}>
                  <div style={catHeader}>
                    {(() => { const Icon = CATEGORY_ICON[cat]; return <Icon size={14} style={{ marginRight: 5 }} />; })()}
                    {CATEGORY_LABEL[cat].toUpperCase()}
                  </div>
                  {files.map((f) => (
                    <button
                      key={f.filename}
                      onClick={() => handleSelectFile(f)}
                      style={fileBtn(selectedFile?.filename === f.filename)}
                    >
                      {f.filename.split("/").pop()}
                    </button>
                  ))}
                </div>
              );
            })}
            {memoryFiles.length === 0 && (
              <p style={mutedText}>Sin archivos de memoria. Conecta un proyecto.</p>
            )}
          </div>

          {/* Content Pane */}
          <div style={contentPane}>
            {selectedFile ? (
              <>
                <div style={fileHeader}>
                  <div>
                    <span style={{ ...catBadge, display: "inline-flex", alignItems: "center", gap: 4 }}>{(() => { const Icon = CATEGORY_ICON[selectedFile.category]; return <Icon size={12} />; })()} {CATEGORY_LABEL[selectedFile.category]}</span>
                    <span style={filenameLabel}>{selectedFile.filename}</span>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    {editMode ? (
                      <>
                        <button onClick={handleSave} disabled={saving} style={btnGreen}>
                          {saving ? "Guardando..." : "Guardar"}
                        </button>
                        <button onClick={handleCancelEdit} style={btnGray}>
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <button onClick={handleEdit} style={btnAccent}>
                        Editar
                      </button>
                    )}
                  </div>
                </div>
                {saveError && <div style={errorBanner}>{saveError}</div>}
                {editMode ? (
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    style={editTextarea}
                    spellCheck={false}
                  />
                ) : (
                  <pre style={contentPre}>{selectedFile.content}</pre>
                )}
                <div style={fileFooter}>
                  Actualizado: {new Date(selectedFile.updatedAt).toLocaleString("es")}
                </div>
              </>
            ) : (
              <div style={emptyState}>
                <p>Selecciona un archivo para ver su contenido.</p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <LearningReview />
      )}
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────

const C = {
  bg: "var(--color-bg-base)",
  surface: "var(--color-bg-subtle)",
  border: "var(--color-border-subtle)",
  text: "var(--color-text-primary)",
  muted: "var(--color-text-muted)",
  accent: "var(--color-accent)",
  green: "var(--color-success)",
  red: "var(--color-error)",
  gray: "var(--color-bg-element)",
};

const panelRoot: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  height: "100%",
  background: C.bg,
  color: C.text,
  fontFamily: "inherit",
  overflow: "hidden",
};

const innerTabBar: React.CSSProperties = {
  display: "flex",
  borderBottom: `1px solid ${C.border}`,
  background: C.surface,
  flexShrink: 0,
};

function innerTab(active: boolean): React.CSSProperties {
  return {
    background: active ? C.bg : "none",
    border: "none",
    borderBottom: active ? `2px solid ${C.accent}` : "2px solid transparent",
    color: active ? C.text : C.muted,
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    padding: "7px 14px",
    cursor: "pointer",
    letterSpacing: 1,
  };
}

const filesLayout: React.CSSProperties = {
  display: "flex",
  flex: 1,
  overflow: "hidden",
};

const sidebar: React.CSSProperties = {
  width: 160,
  borderRight: `1px solid ${C.border}`,
  padding: "10px 8px",
  overflowY: "auto",
  flexShrink: 0,
  background: C.surface,
};

const catHeader: React.CSSProperties = {
  color: C.muted,
  fontSize: "var(--font-size-xs)",
  letterSpacing: 2,
  marginBottom: 4,
  padding: "0 4px",
};

function fileBtn(active: boolean): React.CSSProperties {
  return {
    display: "block",
    width: "100%",
    background: active ? "rgba(198,123,92,0.13)" : "none",
    border: "none",
    borderLeft: active ? `2px solid ${C.accent}` : "2px solid transparent",
    color: active ? C.text : C.muted,
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    padding: "4px 8px",
    textAlign: "left",
    cursor: "pointer",
    marginBottom: 1,
    wordBreak: "break-all",
  };
}

const contentPane: React.CSSProperties = {
  flex: 1,
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
};

const fileHeader: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "8px 12px",
  borderBottom: `1px solid ${C.border}`,
  background: C.surface,
  flexShrink: 0,
  gap: 8,
  flexWrap: "wrap",
};

const catBadge: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  color: C.accent,
  marginRight: 8,
};

const filenameLabel: React.CSSProperties = {
  fontSize: "var(--font-size-sm)",
  color: C.text,
  fontFamily: "monospace",
};

const contentPre: React.CSSProperties = {
  flex: 1,
  margin: 0,
  padding: "12px 14px",
  overflowY: "auto",
  fontSize: "var(--font-size-sm)",
  lineHeight: 1.7,
  color: C.text,
  fontFamily: "monospace",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};

const editTextarea: React.CSSProperties = {
  flex: 1,
  margin: "0",
  padding: "12px 14px",
  resize: "none",
  background: C.bg,
  border: "none",
  borderTop: `1px solid ${C.border}`,
  color: C.text,
  fontFamily: "monospace",
  fontSize: "var(--font-size-sm)",
  lineHeight: 1.7,
  outline: "none",
};

const fileFooter: React.CSSProperties = {
  fontSize: "var(--font-size-xs)",
  color: C.muted,
  padding: "4px 12px",
  borderTop: `1px solid ${C.border}`,
  background: C.surface,
  flexShrink: 0,
};

const emptyState: React.CSSProperties = {
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: C.muted,
  fontSize: "var(--font-size-base)",
};

const mutedText: React.CSSProperties = {
  color: C.muted,
  fontSize: "var(--font-size-sm)",
  lineHeight: 1.5,
};

const errorBanner: React.CSSProperties = {
  background: "rgba(139,58,58,0.2)",
  border: "1px solid var(--color-error)",
  color: "#e08080",
  fontSize: "var(--font-size-sm)",
  padding: "4px 12px",
  flexShrink: 0,
};

function btnBase(): React.CSSProperties {
  return {
    border: "none",
    fontFamily: "inherit",
    fontSize: "var(--font-size-sm)",
    padding: "4px 10px",
    cursor: "pointer",
    borderRadius: 2,
  };
}

const btnAccent: React.CSSProperties = {
  ...btnBase(),
  background: C.accent,
  color: "var(--color-bg-base)",
};

const btnGreen: React.CSSProperties = {
  ...btnBase(),
  background: C.green,
  color: C.text,
};

const btnGray: React.CSSProperties = {
  ...btnBase(),
  background: C.gray,
  color: C.text,
};
