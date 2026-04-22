import React, { useState, useMemo } from "react";
import { useOfficeStore } from "../store";
import { ApiResponseViewer } from "./ApiResponseViewer";
import { ApiEnvironmentSelector } from "./ApiEnvironmentSelector";
import { insetStyle } from "../styles/themeStyles";
import type { ApiRequest, ApiTab, SavedSnapshot } from "@oficina/shared";
import { computeSchemaHash } from "@oficina/shared";
import { Archive } from "lucide-react";
import "./rpg-chat.css";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"] as const;

const METHOD_COLORS: Record<string, string> = {
  GET: "var(--color-method-get)",
  POST: "var(--color-method-post)",
  PUT: "var(--color-method-put)",
  PATCH: "var(--color-method-patch)",
  DELETE: "var(--color-method-delete)",
  OPTIONS: "var(--color-method-options)",
  HEAD: "var(--color-method-head)",
};

type Tab = "params" | "headers" | "body" | "auth" | "saved";

export function ApiRequestEditor({ tab }: { tab: ApiTab }) {
  const theme = useOfficeStore((s) => s.theme);
  const updateTab = useOfficeStore((s) => s.updateApiTab);
  const selectedEnvId = useOfficeStore((s) => s.apiSelectedEnvId);
  const environments = useOfficeStore((s) => s.apiEnvironments);
  const localOverrides = useOfficeStore((s) => s.apiLocalOverrides);

  const snapshots = useOfficeStore((s) => s.apiSavedSnapshots);
  const setSnapshots = useOfficeStore((s) => s.setApiSavedSnapshots);
  const requestSnapshots = snapshots.filter((s: SavedSnapshot) => s.requestId === tab.requestId);
  const snapshotCount = requestSnapshots.length;

  const refreshSnapshots = async () => {
    try {
      const res = await fetch("/api/postman/snapshots");
      const data = await res.json();
      setSnapshots(data.snapshots || []);
    } catch (err) {
      console.error("[snapshots] refresh error", err);
    }
  };

  const activeRequest = tab.request;
  const response = tab.response;

  const [editorTab, setEditorTab] = useState<Tab>("headers");

  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  const update = (partial: Partial<ApiRequest>) => {
    const newRequest = { ...activeRequest, ...partial };
    const dirty = JSON.stringify(newRequest) !== JSON.stringify(tab.originalRequest);
    updateTab(tab.id, { request: newRequest, dirty });
  };

  // Check if there are unresolved {{variables}} in URL (not covered by env or overrides)
  const hasUnresolvedVars = useMemo(() => {
    const matches = activeRequest.url.match(/\{\{(\w+)\}\}/g) || [];
    if (matches.length === 0) return false;
    const env = environments.find((e: any) => (e.uid || e.id) === selectedEnvId);
    const resolvedKeys = new Set([
      ...(env?.values?.filter((v: any) => v.enabled && v.value).map((v: any) => v.key) || []),
      ...Object.entries(localOverrides).filter(([, v]) => v).map(([k]) => k),
    ]);
    return matches.some((m: string) => !resolvedKeys.has(m.replace(/\{\{|\}\}/g, "")));
  }, [activeRequest.url, selectedEnvId, environments, localOverrides]);

  // Count items per tab for badges
  const headerCount = activeRequest.headers.filter(h => h.key).length;
  const paramCount = activeRequest.params.filter(p => p.key).length;
  const hasBody = activeRequest.body.mode !== "none" && activeRequest.body.content;
  const hasAuth = activeRequest.auth.type !== "none";

  const send = async () => {
    updateTab(tab.id, { sending: true, response: null, error: null });
    try {
      // Build headers from key-value pairs
      const headersObj: Record<string, string> = {};
      for (const h of activeRequest.headers) {
        if (h.enabled && h.key) headersObj[h.key] = h.value;
      }

      // Add auth headers
      if (activeRequest.auth.type === "bearer" && activeRequest.auth.token) {
        headersObj["Authorization"] = `Bearer ${activeRequest.auth.token}`;
      } else if (activeRequest.auth.type === "basic" && activeRequest.auth.username) {
        headersObj["Authorization"] = `Basic ${btoa(`${activeRequest.auth.username}:${activeRequest.auth.password || ""}`)}`;
      } else if (activeRequest.auth.type === "apikey" && activeRequest.auth.apiKey) {
        headersObj[activeRequest.auth.apiKeyHeader || "X-API-Key"] = activeRequest.auth.apiKey;
      }

      // Separate path params from query params
      let url = activeRequest.url;
      const pathParamNames = new Set((url.match(/:(\w+)/g) || []).map(m => m.slice(1)));

      // Replace :pathParams in URL with their values from params tab
      const paramMap = new Map(activeRequest.params.filter(p => p.enabled).map(p => [p.key, p.value]));
      url = url.replace(/:(\w+)/g, (match, param) => paramMap.get(param) || match);

      // Build query string ONLY from non-path params
      const queryParams = activeRequest.params.filter(p => p.enabled && p.key && !pathParamNames.has(p.key));
      if (queryParams.length > 0) {
        const qs = queryParams.map(p => `${encodeURIComponent(p.key)}=${encodeURIComponent(p.value)}`).join("&");
        url += (url.includes("?") ? "&" : "?") + qs;
      }

      // Build all variable values (env + overrides merged)
      const env = environments.find((e: any) => (e.uid || e.id) === selectedEnvId);
      const allVars: Record<string, string> = {};
      if (env) {
        for (const v of (env as any).values || []) {
          if (v.enabled && v.value) allVars[v.key] = v.value;
        }
      }
      // Local overrides take precedence
      for (const [k, v] of Object.entries(localOverrides)) {
        if (v) allVars[k] = v;
      }

      // Resolve {{variables}} in URL, headers, body, and auth token CLIENT-SIDE
      const resolveVars = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (m, key) => allVars[key] || m);

      url = resolveVars(url);
      for (const [k, v] of Object.entries(headersObj)) {
        headersObj[k] = resolveVars(v);
      }

      // Body
      let body = activeRequest.body.mode !== "none" ? activeRequest.body.content : null;
      if (body) body = resolveVars(body);
      if (body && activeRequest.body.mode === "json" && !headersObj["Content-Type"]) {
        headersObj["Content-Type"] = "application/json";
      }

      // Validate URL before sending
      if (url.includes("{{")) {
        updateTab(tab.id, {
          error: `Variables sin resolver en la URL: ${url.match(/\{\{\w+\}\}/g)?.join(", ")}`,
          sending: false,
        });
        return;
      }

      const res = await fetch("/api/postman/request/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method: activeRequest.method,
          url,
          headers: headersObj,
          body,
          allowPrivateIPs: true,
        }),
      });
      const data = await res.json();
      if (data.error && !data.status) {
        updateTab(tab.id, { error: data.error, sending: false });
      } else {
        updateTab(tab.id, {
          response: {
            status: data.status,
            statusText: data.statusText,
            headers: data.headers || {},
            body: data.body || "",
            duration: data.duration || 0,
            size: data.size || 0,
          },
          error: null,
          sending: false,
        });
      }
    } catch (err: any) {
      updateTab(tab.id, { error: err.message, sending: false });
    }
  };

  const inputStyle: React.CSSProperties = {
    background: "var(--input-bg)",
    border: "1px solid var(--input-border)",
    color: "var(--color-text-primary)",
    padding: "6px 10px",
    fontSize: "var(--font-size-sm)",
    borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
    fontFamily: "'JetBrains Mono', monospace",
    outline: "none",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", padding: 12, gap: 8, overflow: "auto" }}>
      {/* Request name */}
      <div style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", marginBottom: -4 }}>
        {activeRequest.name}
      </div>

      {/* Top bar: method + URL + send */}
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <select
          value={activeRequest.method}
          onChange={(e) => update({ method: e.target.value })}
          style={{
            ...inputStyle, fontWeight: 700, width: 100,
            color: METHOD_COLORS[activeRequest.method] || "var(--color-text-primary)",
          }}
        >
          {METHODS.map((m) => (
            <option key={m} value={m} style={{ color: METHOD_COLORS[m] }}>{m}</option>
          ))}
        </select>
        <input
          value={activeRequest.url}
          onChange={(e) => update({ url: e.target.value })}
          placeholder="https://api.ejemplo.com/recurso"
          style={{ ...inputStyle, flex: 1 }}
        />
        <button
          className={btnClass}
          onClick={send}
          disabled={tab.sending}
          style={{ padding: "6px 20px", fontWeight: 700, opacity: tab.sending ? 0.6 : 1 }}
        >
          {tab.sending ? "..." : "ENVIAR"}
        </button>
      </div>

      {/* Environment selector — compact */}
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <ApiEnvironmentSelector />
      </div>

      {/* Warning if URL has unresolved {{variables}} */}
      {hasUnresolvedVars && (
        <div style={{
          background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.2)",
          borderRadius: 4, padding: "4px 10px", fontSize: "var(--font-size-xs)",
          color: "#fbbf24",
        }}>
          URL tiene variables sin resolver — selecciona un entorno arriba.
        </div>
      )}

      {/* Tab bar with badges */}
      <div style={{ display: "flex", gap: 2 }}>
        {([
          { id: "params" as Tab, label: "Params", badge: paramCount },
          { id: "headers" as Tab, label: "Headers", badge: headerCount },
          { id: "body" as Tab, label: "Body", badge: hasBody ? 1 : 0 },
          { id: "auth" as Tab, label: "Auth", badge: hasAuth ? 1 : 0 },
          { id: "saved" as Tab, label: "Guardados", badge: snapshotCount },
        ]).map((t) => (
          <button
            key={t.id}
            className={btnClass}
            onClick={() => setEditorTab(t.id)}
            style={{
              padding: "4px 12px", fontSize: "var(--font-size-sm)",
              opacity: editorTab === t.id ? 1 : 0.6,
              borderBottom: editorTab === t.id ? "2px solid var(--color-accent)" : "2px solid transparent",
              display: "flex", alignItems: "center", gap: 4,
            }}
          >
            {t.label}
            {t.badge > 0 && (
              <span style={{
                background: "var(--color-accent)", color: "#000",
                borderRadius: "50%", width: 16, height: 16, fontSize: 9,
                display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 700,
              }}>
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div style={{ ...insetStyle(theme), flex: 1, overflow: "auto", padding: 8, minHeight: 100 }}>
        {editorTab === "params" && (
          <KeyValueTable rows={activeRequest.params} onChange={(params) => update({ params })} theme={theme} />
        )}
        {editorTab === "headers" && (
          <KeyValueTable rows={activeRequest.headers} onChange={(headers) => update({ headers })} theme={theme} />
        )}
        {editorTab === "body" && (
          <BodyEditor body={activeRequest.body} onChange={(body) => update({ body })} theme={theme} />
        )}
        {editorTab === "auth" && (
          <AuthEditor auth={activeRequest.auth} onChange={(auth) => update({ auth })} theme={theme} />
        )}
        {editorTab === "saved" && (
          <SavedSnapshotsPanel
            snapshots={requestSnapshots}
            tab={tab}
            onLoad={(snapshot) => {
              updateTab(tab.id, {
                request: { ...snapshot.request },
                originalRequest: { ...snapshot.request },
                response: { ...snapshot.response },
                dirty: false,
                error: null,
              });
            }}
            onRefresh={refreshSnapshots}
          />
        )}
      </div>

      {/* Error */}
      {tab.error && (
        <div style={{
          background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)",
          borderRadius: 4, padding: "8px 12px", fontSize: "var(--font-size-sm)", color: "#ef4444",
        }}>
          Error: {tab.error}
        </div>
      )}

      {/* Schema change warning */}
      {tab.response && requestSnapshots.length > 0 && (() => {
        const currentHash = computeSchemaHash(tab.response!.body);
        const stale = requestSnapshots.filter((s: SavedSnapshot) => s.schemaHash !== currentHash);
        if (stale.length === 0) return null;
        return (
          <div style={{
            background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.2)",
            borderRadius: 4, padding: "6px 10px", fontSize: "var(--font-size-xs)",
            color: "var(--color-warning)",
          }}>
            La estructura de respuesta cambio respecto a {stale.length} snapshot(s) guardado(s).
            Considera actualizar o guardar como nuevo.
          </div>
        );
      })()}

      {/* Response viewer */}
      {tab.response && (
        <div style={{ flexShrink: 0, minHeight: 200, maxHeight: "40%" }}>
          <ApiResponseViewer response={tab.response} tab={tab} onSnapshotSaved={refreshSnapshots} />
        </div>
      )}
    </div>
  );
}

/* ---- Key-Value Table ---- */

function KeyValueTable({
  rows, onChange, theme,
}: {
  rows: Array<{ key: string; value: string; enabled: boolean }>;
  onChange: (rows: Array<{ key: string; value: string; enabled: boolean }>) => void;
  theme: string;
}) {
  const inputStyle: React.CSSProperties = {
    background: "var(--input-bg)", border: "1px solid var(--input-border)",
    color: "var(--color-text-primary)", padding: "4px 8px",
    fontSize: "var(--font-size-sm)", borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
    fontFamily: "'JetBrains Mono', monospace", width: "100%", outline: "none",
  };

  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  return (
    <div>
      {rows.length === 0 && (
        <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", padding: "8px 0" }}>
          Sin parametros. Click "+ Agregar" para anadir.
        </div>
      )}
      {rows.map((row, i) => (
        <div key={i} style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 4 }}>
          <input
            type="checkbox" checked={row.enabled}
            onChange={(e) => { const next = [...rows]; next[i] = { ...next[i], enabled: e.target.checked }; onChange(next); }}
            style={{ accentColor: "var(--color-accent)" }}
          />
          <input
            style={{ ...inputStyle, flex: 1, opacity: row.enabled ? 1 : 0.4 }}
            value={row.key} placeholder="clave"
            onChange={(e) => { const next = [...rows]; next[i] = { ...next[i], key: e.target.value }; onChange(next); }}
          />
          <input
            style={{ ...inputStyle, flex: 1, opacity: row.enabled ? 1 : 0.4 }}
            value={row.value} placeholder="valor"
            onChange={(e) => { const next = [...rows]; next[i] = { ...next[i], value: e.target.value }; onChange(next); }}
          />
          <button onClick={() => onChange(rows.filter((_, idx) => idx !== i))}
            style={{ background: "none", border: "none", color: "var(--color-text-muted)", cursor: "pointer", fontSize: 14, padding: "0 4px" }}>
            ✕
          </button>
        </div>
      ))}
      <button className={btnClass} onClick={() => onChange([...rows, { key: "", value: "", enabled: true }])}
        style={{ marginTop: 4, padding: "3px 12px", fontSize: "var(--font-size-xs)" }}>
        + Agregar
      </button>
    </div>
  );
}

/* ---- Body Editor ---- */

function BodyEditor({
  body, onChange, theme,
}: {
  body: { mode: "none" | "raw" | "json" | "form-urlencoded"; content: string };
  onChange: (body: { mode: "none" | "raw" | "json" | "form-urlencoded"; content: string }) => void;
  theme: string;
}) {
  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", gap: 4 }}>
        {(["none", "json", "raw", "form-urlencoded"] as const).map((m) => (
          <button key={m} className={btnClass}
            onClick={() => onChange({ ...body, mode: m })}
            style={{ padding: "3px 10px", fontSize: "var(--font-size-xs)", opacity: body.mode === m ? 1 : 0.5 }}>
            {m === "none" ? "Ninguno" : m === "form-urlencoded" ? "Form" : m.toUpperCase()}
          </button>
        ))}
      </div>
      {body.mode !== "none" && (
        <textarea
          value={body.content}
          onChange={(e) => onChange({ ...body, content: e.target.value })}
          style={{
            background: "var(--input-bg)", border: "1px solid var(--input-border)",
            color: "var(--color-text-primary)", padding: "8px 10px",
            fontSize: "var(--font-size-sm)", borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
            minHeight: 120, resize: "vertical", fontFamily: "'JetBrains Mono', monospace", outline: "none",
          }}
          placeholder={body.mode === "json" ? '{\n  "clave": "valor"\n}' : "key=value&key2=value2"}
        />
      )}
    </div>
  );
}

/* ---- Auth Editor ---- */

function AuthEditor({
  auth, onChange, theme,
}: {
  auth: { type: "none" | "bearer" | "basic" | "apikey"; token?: string; username?: string; password?: string; apiKey?: string; apiKeyHeader?: string };
  onChange: (auth: any) => void;
  theme: string;
}) {
  const inputStyle: React.CSSProperties = {
    background: "var(--input-bg)", border: "1px solid var(--input-border)",
    color: "var(--color-text-primary)", padding: "6px 10px",
    fontSize: "var(--font-size-sm)", borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
    fontFamily: "'JetBrains Mono', monospace", width: "100%", outline: "none",
  };

  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 4 }}>
        {(["none", "bearer", "basic", "apikey"] as const).map((t) => (
          <button key={t} className={btnClass}
            onClick={() => onChange({ ...auth, type: t })}
            style={{ padding: "3px 10px", fontSize: "var(--font-size-xs)", opacity: auth.type === t ? 1 : 0.5 }}>
            {t === "none" ? "Ninguno" : t === "bearer" ? "Bearer" : t === "basic" ? "Basic" : "API Key"}
          </button>
        ))}
      </div>

      {auth.type === "bearer" && (
        <div>
          <label style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", marginBottom: 4, display: "block" }}>Token</label>
          <input style={inputStyle} value={auth.token || ""}
            onChange={(e) => onChange({ ...auth, token: e.target.value })}
            placeholder="eyJhbGciOiJ..." />
        </div>
      )}

      {auth.type === "basic" && (
        <>
          <div>
            <label style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", marginBottom: 4, display: "block" }}>Usuario</label>
            <input style={inputStyle} value={auth.username || ""}
              onChange={(e) => onChange({ ...auth, username: e.target.value })} placeholder="usuario" />
          </div>
          <div>
            <label style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", marginBottom: 4, display: "block" }}>Contrasena</label>
            <input style={inputStyle} type="password" value={auth.password || ""}
              onChange={(e) => onChange({ ...auth, password: e.target.value })} placeholder="contrasena" />
          </div>
        </>
      )}

      {auth.type === "apikey" && (
        <>
          <div>
            <label style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", marginBottom: 4, display: "block" }}>Header</label>
            <input style={inputStyle} value={auth.apiKeyHeader || "X-API-Key"}
              onChange={(e) => onChange({ ...auth, apiKeyHeader: e.target.value })} placeholder="X-API-Key" />
          </div>
          <div>
            <label style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", marginBottom: 4, display: "block" }}>Valor</label>
            <input style={inputStyle} value={auth.apiKey || ""}
              onChange={(e) => onChange({ ...auth, apiKey: e.target.value })} placeholder="tu-api-key..." />
          </div>
        </>
      )}

      {auth.type !== "none" && (
        <div style={{ fontSize: "var(--font-size-xs)", color: "var(--color-text-muted)", marginTop: 4 }}>
          La autenticacion se agrega automaticamente al header al enviar.
        </div>
      )}
    </div>
  );
}

/* ---- Saved Snapshots Panel ---- */

function SavedSnapshotsPanel({
  snapshots,
  tab,
  onLoad,
  onRefresh,
}: {
  snapshots: SavedSnapshot[];
  tab: ApiTab;
  onLoad: (snapshot: SavedSnapshot) => void;
  onRefresh: () => void;
}) {
  const theme = useOfficeStore((s) => s.theme);
  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = snapshots.find((s) => s.id === selectedId);

  if (snapshots.length === 0) {
    return (
      <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-xs)", padding: "16px 0", textAlign: "center" }}>
        Sin respuestas guardadas para este request.
        Envia una peticion y usa "Guardar" en la respuesta.
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {snapshots.map((snap) => (
        <div
          key={snap.id}
          onClick={() => setSelectedId(snap.id === selectedId ? null : snap.id)}
          style={{
            padding: "8px 10px",
            background: snap.id === selectedId ? "var(--color-bg-element-hover)" : "transparent",
            borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
            cursor: "pointer",
            border: "1px solid var(--color-border-default)",
          }}
          className="api-tree-item"
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: "var(--font-size-sm)", color: "var(--color-text-primary)", flex: 1 }}>
              {snap.name}
            </span>
            <span style={{
              background: "var(--color-accent)", color: "#000",
              borderRadius: 4, padding: "1px 6px", fontSize: 9, fontWeight: 700,
            }}>
              v{snap.version}
            </span>
          </div>
          <div style={{ display: "flex", gap: 12, fontSize: 11, color: "var(--color-text-muted)", marginTop: 4, flexWrap: "wrap" }}>
            <span>{new Date(snap.updatedAt).toLocaleString("es-CO", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
            {snap.updatedBy && <span>por {snap.updatedBy}</span>}
            <span>{snap.response.status} {snap.response.statusText}</span>
          </div>
          {snap.description && (
            <div style={{ fontSize: 11, color: "var(--color-text-muted)", marginTop: 2, fontStyle: "italic" }}>
              {snap.description}
            </div>
          )}
        </div>
      ))}

      {selected && (
        <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
          <button className={btnClass} onClick={() => onLoad(selected)} style={{ padding: "4px 12px", fontSize: "var(--font-size-xs)" }}>
            Cargar en editor
          </button>
        </div>
      )}
    </div>
  );
}
