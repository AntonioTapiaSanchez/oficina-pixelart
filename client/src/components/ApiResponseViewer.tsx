import React, { useState } from "react";
import type { ApiResponse, ApiTab } from "@oficina/shared";
import { computeSchemaHash } from "@oficina/shared";
import { Save, ChevronDown, ChevronRight } from "lucide-react";
import { useOfficeStore } from "../store";
import { insetStyle } from "../styles/themeStyles";
import "./rpg-chat.css";

type RespTab = "body" | "headers";

function statusColor(status: number): string {
  if (status >= 200 && status < 300) return "#4ade80";
  if (status >= 300 && status < 400) return "#60a5fa";
  if (status >= 400 && status < 500) return "#f59e0b";
  if (status >= 500) return "#ef4444";
  return "#94a3b8";
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function prettyJson(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

export function ApiResponseViewer({
  response,
  tab: apiTab,
  onSnapshotSaved,
}: {
  response: ApiResponse;
  tab?: ApiTab;
  onSnapshotSaved?: () => void;
}) {
  const theme = useOfficeStore((s) => s.theme);
  const [tab, setTab] = useState<RespTab>("body");
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveDesc, setSaveDesc] = useState("");
  const [saving, setSaving] = useState(false);

  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn-sm dm-btn";

  const color = statusColor(response.status);

  const inputStyle: React.CSSProperties = {
    background: "var(--input-bg)", border: "1px solid var(--input-border)",
    color: "var(--color-text-primary)", padding: "4px 8px",
    fontSize: "var(--font-size-sm)", borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
    fontFamily: "'JetBrains Mono', monospace", outline: "none", width: "100%",
    boxSizing: "border-box" as const,
  };

  const saveSnapshot = async () => {
    if (!saveName.trim() || !apiTab) return;
    setSaving(true);
    try {
      const snapshot = {
        id: crypto.randomUUID(),
        name: saveName.trim(),
        description: saveDesc.trim() || undefined,
        requestId: apiTab.requestId,
        collectionUid: apiTab.collectionUid,
        version: 1,
        savedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        schemaHash: computeSchemaHash(response.body),
        request: apiTab.request,
        response,
      };
      await fetch("/api/postman/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(snapshot),
      });
      setShowSaveForm(false);
      setSaveName("");
      setSaveDesc("");
      onSnapshotSaved?.();
    } catch (err) {
      console.error("[snapshot] save error", err);
    }
    setSaving(false);
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        height: "100%",
      }}
    >
      {/* Status bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          fontSize: "var(--font-size-sm)",
        }}
      >
        <span
          style={{
            background: color,
            color: "#000",
            fontWeight: 700,
            padding: "2px 8px",
            borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
            fontSize: "12px",
          }}
        >
          {response.status} {response.statusText}
        </span>
        <span style={{ color: "var(--color-text-muted)" }}>
          {response.duration}ms
        </span>
        <span style={{ color: "var(--color-text-muted)" }}>
          {formatSize(response.size)}
        </span>
        {apiTab && (
          <button
            className={btnClass}
            onClick={() => setShowSaveForm(!showSaveForm)}
            style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 4, padding: "2px 8px", fontSize: 11 }}
            title="Guardar respuesta"
          >
            <Save size={12} /> Guardar
          </button>
        )}
      </div>

      {showSaveForm && (
        <div style={{
          display: "flex", flexDirection: "column", gap: 4,
          padding: 8, background: "var(--color-bg-element)",
          borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
          border: "1px solid var(--color-border-default)",
        }}>
          <input
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder="Nombre (ej: Respuesta exitosa usuarios MX)"
            style={inputStyle}
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && saveSnapshot()}
          />
          <input
            value={saveDesc}
            onChange={(e) => setSaveDesc(e.target.value)}
            placeholder="Descripcion (opcional)"
            style={inputStyle}
          />
          <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
            <button className={btnClass} onClick={() => setShowSaveForm(false)} style={{ padding: "3px 10px", fontSize: 11 }}>Cancelar</button>
            <button className={btnClass} onClick={saveSnapshot} disabled={saving || !saveName.trim()} style={{ padding: "3px 10px", fontSize: 11, opacity: saving ? 0.6 : 1 }}>
              {saving ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </div>
      )}

      {/* Tab bar */}
      <div style={{ display: "flex", gap: 2 }}>
        {(["body", "headers"] as RespTab[]).map((t) => (
          <button
            key={t}
            className={btnClass}
            onClick={() => setTab(t)}
            style={{
              padding: "3px 10px",
              fontSize: "var(--font-size-sm)",
              opacity: tab === t ? 1 : 0.6,
              borderBottom:
                tab === t
                  ? "2px solid var(--color-accent)"
                  : "2px solid transparent",
            }}
          >
            {t === "body" ? "Body" : "Headers"}
          </button>
        ))}
      </div>

      {/* Content */}
      <div style={{ ...insetStyle(theme), flex: 1, overflow: "auto", padding: 8 }}>
        {tab === "body" && (
          <JsonBody body={response.body} />
        )}
        {tab === "headers" && (
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: "var(--font-size-sm)",
            }}
          >
            <thead>
              <tr style={{ color: "var(--color-text-muted)" }}>
                <th style={{ textAlign: "left", padding: "2px 6px" }}>
                  Clave
                </th>
                <th style={{ textAlign: "left", padding: "2px 6px" }}>
                  Valor
                </th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(response.headers).map(([key, value]) => (
                <tr key={key}>
                  <td
                    style={{
                      padding: "2px 6px",
                      color: "var(--color-text-secondary)",
                      fontWeight: 600,
                    }}
                  >
                    {key}
                  </td>
                  <td
                    style={{
                      padding: "2px 6px",
                      color: "var(--color-text-primary)",
                      wordBreak: "break-all",
                    }}
                  >
                    {value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ---- Interactive JSON Body Viewer ---- */

function JsonBody({ body }: { body: string }) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    // Not JSON — show as plain text
    return (
      <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 12, fontFamily: "'JetBrains Mono', monospace", color: "var(--color-text-primary)", lineHeight: 1.5 }}>
        {body}
      </pre>
    );
  }
  return (
    <div style={{ fontSize: 12, fontFamily: "'JetBrains Mono', monospace", lineHeight: 1.6 }}>
      <JsonNode value={parsed} depth={0} defaultOpen />
    </div>
  );
}

function JsonNode({ value, depth, label, defaultOpen = false }: { value: unknown; depth: number; label?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen || depth < 1);
  const indent = depth * 16;

  // Primitives
  if (value === null) return <JsonLine indent={indent} label={label}><span style={{ color: "var(--color-text-muted)" }}>null</span></JsonLine>;
  if (typeof value === "boolean") return <JsonLine indent={indent} label={label}><span style={{ color: "var(--color-method-put)" }}>{String(value)}</span></JsonLine>;
  if (typeof value === "number") return <JsonLine indent={indent} label={label}><span style={{ color: "var(--color-method-post)" }}>{value}</span></JsonLine>;
  if (typeof value === "string") return <JsonLine indent={indent} label={label}><span style={{ color: "var(--color-method-get)" }}>"{value.length > 300 ? value.slice(0, 300) + "..." : value}"</span></JsonLine>;

  // Array
  if (Array.isArray(value)) {
    if (value.length === 0) return <JsonLine indent={indent} label={label}><span style={{ color: "var(--color-text-muted)" }}>{"[]"}</span></JsonLine>;
    return (
      <div>
        <div
          onClick={() => setOpen(!open)}
          style={{ paddingLeft: indent, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, color: "var(--color-text-primary)" }}
        >
          <span style={{ color: "var(--color-text-muted)", flexShrink: 0 }}>
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
          {label != null && <span style={{ color: "var(--color-method-options)" }}>{label}</span>}
          {label != null && <span style={{ color: "var(--color-text-muted)" }}>: </span>}
          <span style={{ color: "var(--color-text-muted)" }}>[{value.length}]</span>
        </div>
        {open && value.map((item, i) => (
          <JsonNode key={i} value={item} depth={depth + 1} label={String(i)} />
        ))}
      </div>
    );
  }

  // Object
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return <JsonLine indent={indent} label={label}><span style={{ color: "var(--color-text-muted)" }}>{"{}"}</span></JsonLine>;
    return (
      <div>
        <div
          onClick={() => setOpen(!open)}
          style={{ paddingLeft: indent, cursor: "pointer", display: "flex", alignItems: "center", gap: 4, color: "var(--color-text-primary)" }}
        >
          <span style={{ color: "var(--color-text-muted)", flexShrink: 0 }}>
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
          {label != null && <span style={{ color: "var(--color-method-options)" }}>{label}</span>}
          {label != null && <span style={{ color: "var(--color-text-muted)" }}>: </span>}
          <span style={{ color: "var(--color-text-muted)" }}>{"{"}{entries.length}{"}"}</span>
        </div>
        {open && entries.map(([k, v]) => (
          <JsonNode key={k} value={v} depth={depth + 1} label={k} />
        ))}
      </div>
    );
  }

  return <JsonLine indent={indent} label={label}><span>{String(value)}</span></JsonLine>;
}

function JsonLine({ indent, label, children }: { indent: number; label?: string; children: React.ReactNode }) {
  return (
    <div style={{ paddingLeft: indent + 20, display: "flex", gap: 4, color: "var(--color-text-primary)" }}>
      {label != null && <span style={{ color: "var(--color-method-options)" }}>{label}</span>}
      {label != null && <span style={{ color: "var(--color-text-muted)" }}>: </span>}
      {children}
    </div>
  );
}
