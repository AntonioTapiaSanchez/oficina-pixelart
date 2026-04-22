import React, { useState, useMemo } from "react";
import { FolderClosed, FolderOpen, Package, Loader2, ChevronDown, ChevronRight } from "lucide-react";
import { useOfficeStore } from "../store";
import { insetStyle } from "../styles/themeStyles";
import type { ApiCollection, ApiFolder, ApiRequestMeta } from "@oficina/shared";
import "./rpg-chat.css";

const METHOD_COLORS: Record<string, string> = {
  GET: "var(--color-method-get)",
  POST: "var(--color-method-post)",
  PUT: "var(--color-method-put)",
  PATCH: "var(--color-method-patch)",
  DELETE: "var(--color-method-delete)",
  OPTIONS: "var(--color-method-options)",
  HEAD: "var(--color-method-head)",
};

export function ApiCollectionTree() {
  const theme = useOfficeStore((s) => s.theme);
  const collections = useOfficeStore((s) => s.apiCollections);
  const setCollections = useOfficeStore((s) => s.setApiCollections);
  const tabs = useOfficeStore((s) => s.apiTabs);
  const addTab = useOfficeStore((s) => s.addApiTab);
  const setActiveTab = useOfficeStore((s) => s.setActiveApiTab);

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loadedCollections, setLoadedCollections] = useState<Record<string, ApiCollection>>({});
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showNewCol, setShowNewCol] = useState(false);
  const [newColName, setNewColName] = useState("");
  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [newReqParent, setNewReqParent] = useState<string | null>(null);
  const [newReqName, setNewReqName] = useState("");

  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";
  const inputStyle: React.CSSProperties = {
    flex: 1,
    background: "var(--input-bg)",
    border: "1px solid var(--input-border)",
    color: "var(--color-text-primary)",
    padding: "4px 8px",
    fontSize: "var(--font-size-sm)",
    borderRadius: theme === "pixelart" ? 0 : "var(--radius-sm)",
    outline: "none",
  };

  // Filter collections by search
  const filteredCollections = useMemo(() => {
    if (!search.trim()) return collections;
    const q = search.toLowerCase();
    return collections.filter((c: any) => c.name?.toLowerCase().includes(q));
  }, [collections, search]);

  const toggle = async (colId: string, uid?: string) => {
    const next = new Set(expanded);
    if (next.has(colId)) {
      next.delete(colId);
    } else {
      next.add(colId);
      if (!loadedCollections[colId] && uid) {
        setLoadingId(colId);
        try {
          const res = await fetch(`/api/postman/collections/${uid}`);
          const data = await res.json();
          if (data.collection) {
            const col = parseCollection(data.collection, colId, uid);
            setLoadedCollections((prev) => ({ ...prev, [colId]: col }));
          }
        } catch (err) {
          console.error("[api-tree] fetch collection", err);
        }
        setLoadingId(null);
      }
    }
    setExpanded(next);
  };

  const toggleNode = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  };

  const loadRequest = async (colUid: string, reqId: string) => {
    // Check if already open in a tab
    const existingTab = tabs.find((t) => t.requestId === reqId);
    if (existingTab) {
      setActiveTab(existingTab.id);
      return;
    }

    try {
      const res = await fetch(`/api/postman/collections/${colUid}`);
      const data = await res.json();
      if (!data.collection) return;
      const req = findRequest(data.collection.item || [], reqId);
      if (req) {
        const rawUrl = buildUrl(req.request?.url);
        const queryParams = extractParams(req.request?.url);
        const pathParamMatches = rawUrl.match(/:(\w+)/g) || [];
        const pathParams = pathParamMatches.map((m: string) => ({
          key: m.slice(1), value: "", enabled: true,
        }));
        const existingKeys = new Set(queryParams.map((p: any) => p.key));
        const allParams = [
          ...pathParams.filter((p: any) => !existingKeys.has(p.key)),
          ...queryParams,
        ];

        const request = {
          id: reqId,
          name: req.name || "Sin nombre",
          method: req.request?.method || "GET",
          url: rawUrl,
          headers: (req.request?.header || []).map((h: any) => ({
            key: h.key || "", value: h.value || "", enabled: !h.disabled,
          })),
          params: allParams,
          body: parseBody(req.request?.body),
          auth: parseAuth(req.request?.auth),
        };

        addTab({
          id: crypto.randomUUID(),
          requestId: reqId,
          collectionUid: colUid,
          request,
          originalRequest: JSON.parse(JSON.stringify(request)),
          response: null,
          error: null,
          sending: false,
          dirty: false,
        });
      }
    } catch (err) {
      console.error("[api-tree] load request", err);
    }
  };

  const createCollection = async () => {
    if (!newColName.trim()) return;
    try {
      const res = await fetch("/api/postman/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newColName.trim() }),
      });
      const data = await res.json();
      if (data.collection) {
        setCollections([...collections, {
          id: data.collection.id, uid: data.collection.uid,
          name: newColName.trim(), folders: [], requests: [],
        }]);
      }
      setNewColName("");
      setShowNewCol(false);
    } catch (err) {
      console.error("[api-tree] create collection", err);
    }
  };

  const reloadCollection = async (col: any) => {
    if (!col?.uid) return;
    const res = await fetch(`/api/postman/collections/${col.uid}`);
    const data = await res.json();
    if (data.collection) {
      const parsed = parseCollection(data.collection, col.id, col.uid);
      setLoadedCollections((prev) => ({ ...prev, [col.id]: parsed }));
    }
  };

  const createFolder = async (colId: string) => {
    if (!newFolderName.trim()) return;
    try {
      await fetch(`/api/postman/collections/${colId}/folders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newFolderName.trim() }),
      });
      const col = collections.find((c: any) => c.uid === colId || c.id === colId);
      await reloadCollection(col);
      setNewFolderName("");
      setNewFolderParent(null);
    } catch (err) {
      console.error("[api-tree] create folder", err);
    }
  };

  const createRequest = async (colId: string) => {
    if (!newReqName.trim()) return;
    try {
      await fetch(`/api/postman/collections/${colId}/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newReqName.trim(), method: "GET", url: "" }),
      });
      const col = collections.find((c: any) => c.uid === colId || c.id === colId);
      await reloadCollection(col);
      setNewReqName("");
      setNewReqParent(null);
    } catch (err) {
      console.error("[api-tree] create request", err);
    }
  };

  const deleteRequest = async (colUid: string, reqId: string) => {
    try {
      const col = collections.find((c: any) => c.uid === colUid);
      await fetch(`/api/postman/collections/${col?.id || colUid}/requests/${reqId}`, { method: "DELETE" });
      await reloadCollection(col);
    } catch (err) {
      console.error("[api-tree] delete request", err);
    }
  };

  const renderFolder = (folder: ApiFolder, colUid: string, depth: number): React.JSX.Element => {
    const isOpen = expanded.has(folder.id);
    const totalItems = folder.folders.length + folder.requests.length;
    return (
      <div key={folder.id}>
        <div
          onClick={() => toggleNode(folder.id)}
          style={{
            display: "flex", alignItems: "flex-start", gap: 6,
            padding: "4px 8px", paddingLeft: depth * 16 + 8,
            cursor: "pointer", fontSize: "var(--font-size-sm)",
            borderRadius: 4,
          }}
          className="api-tree-item"
          title={folder.name}
        >
          <span style={{ color: "var(--color-text-muted)", flexShrink: 0, marginTop: 1 }}>
            {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
          <span style={{ color: "var(--color-method-put)", flexShrink: 0, marginTop: 1 }}>
            {isOpen ? <FolderOpen size={14} /> : <FolderClosed size={14} />}
          </span>
          <span style={{
            flex: 1, color: "var(--color-text-primary)",
            wordBreak: "break-word", lineHeight: 1.3,
          }}>
            {folder.name}
          </span>
          <span style={{ color: "var(--color-text-muted)", fontSize: 10, flexShrink: 0, marginTop: 1 }}>{totalItems}</span>
        </div>
        {isOpen && (
          <>
            {folder.folders.map((f) => renderFolder(f, colUid, depth + 1))}
            {folder.requests.map((r) => renderRequest(r, colUid, depth + 1))}
          </>
        )}
      </div>
    );
  };

  const renderRequest = (req: ApiRequestMeta, colUid: string, depth: number): React.JSX.Element => {
    const method = (req.method || "GET").toUpperCase();
    const color = METHOD_COLORS[method] || "var(--color-method-head)";
    return (
      <div
        key={req.id}
        onClick={() => loadRequest(colUid, req.id)}
        style={{
          display: "flex", alignItems: "flex-start", gap: 6,
          padding: "4px 8px", paddingLeft: depth * 16 + 8,
          cursor: "pointer", fontSize: "var(--font-size-sm)",
          borderRadius: 4,
        }}
        className="api-tree-item"
        title={req.name}
      >
        <span style={{
          color, fontWeight: 700, fontSize: 9, minWidth: 32,
          textAlign: "center", padding: "1px 4px",
          background: `color-mix(in srgb, ${color} 15%, transparent)`, borderRadius: 3,
          flexShrink: 0, marginTop: 1,
        }}>
          {method}
        </span>
        <span style={{
          flex: 1, color: "var(--color-text-primary)",
          wordBreak: "break-word", lineHeight: 1.3,
        }}>
          {req.name}
        </span>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", overflow: "hidden" }}>
      {/* Header */}
      <div style={{ padding: "8px 8px 0", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <span style={{ fontWeight: 700, fontSize: "var(--font-size-sm)", color: "var(--color-accent-text)" }}>
            API
          </span>
          <button className={btnClass} onClick={() => setShowNewCol(!showNewCol)}
            style={{ padding: "2px 8px", fontSize: 11 }} title="Nueva coleccion">
            + Coleccion
          </button>
        </div>

        {/* Search */}
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar coleccion..."
          style={{ ...inputStyle, width: "100%", marginBottom: 6, boxSizing: "border-box" }}
        />

        {/* New collection form */}
        {showNewCol && (
          <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
            <input value={newColName} onChange={(e) => setNewColName(e.target.value)}
              placeholder="Nombre..." style={inputStyle}
              onKeyDown={(e) => e.key === "Enter" && createCollection()} autoFocus />
            <button className={btnClass} onClick={createCollection} style={{ padding: "2px 8px", fontSize: 11 }}>OK</button>
          </div>
        )}
      </div>

      {/* Collection list */}
      <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden", ...insetStyle(theme), margin: "0 8px" }}>
        {filteredCollections.length === 0 && (
          <div style={{ color: "var(--color-text-muted)", fontSize: "var(--font-size-sm)", textAlign: "center", padding: 24 }}>
            {search ? "Sin resultados" : "Sin colecciones"}
          </div>
        )}
        {filteredCollections.map((col: any) => {
          const isOpen = expanded.has(col.id);
          const loaded = loadedCollections[col.id];
          const isLoading = loadingId === col.id;
          const colUid = col.uid || col.id;
          return (
            <div key={col.id} style={{ marginBottom: 2 }}>
              {/* Collection header */}
              <div
                onClick={() => toggle(col.id, col.uid)}
                style={{
                  display: "flex", alignItems: "flex-start", gap: 6,
                  padding: "6px 8px", cursor: "pointer",
                  borderRadius: 4, fontWeight: 600,
                  fontSize: "var(--font-size-sm)",
                }}
                className="api-tree-item"
                title={col.name}
              >
                <span style={{ color: "var(--color-text-muted)", flexShrink: 0, marginTop: 1 }}>
                  {isLoading
                    ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                    : isOpen
                      ? <ChevronDown size={12} />
                      : <ChevronRight size={12} />}
                </span>
                <span style={{ color: "var(--color-method-options)", flexShrink: 0, marginTop: 1 }}>
                  <Package size={14} />
                </span>
                <span style={{
                  flex: 1, color: "var(--color-text-primary)",
                  wordBreak: "break-word", lineHeight: 1.3,
                }}>
                  {col.name}
                </span>
              </div>

              {/* Inline actions (visible when expanded) */}
              {isOpen && (
                <div style={{ display: "flex", gap: 4, padding: "2px 8px 4px 32px" }}>
                  <button className={btnClass} onClick={(e) => {
                    e.stopPropagation();
                    setNewFolderParent(newFolderParent === col.id ? null : col.id);
                    setNewReqParent(null);
                  }} style={{ padding: "1px 6px", fontSize: 10 }}>+ Carpeta</button>
                  <button className={btnClass} onClick={(e) => {
                    e.stopPropagation();
                    setNewReqParent(newReqParent === col.id ? null : col.id);
                    setNewFolderParent(null);
                  }} style={{ padding: "1px 6px", fontSize: 10 }}>+ Request</button>
                </div>
              )}

              {/* New folder form */}
              {newFolderParent === col.id && (
                <div style={{ display: "flex", gap: 4, padding: "2px 8px 4px 32px" }}>
                  <input value={newFolderName} onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Nombre carpeta..." style={{ ...inputStyle, padding: "2px 6px" }}
                    onKeyDown={(e) => e.key === "Enter" && createFolder(colUid)} autoFocus />
                  <button className={btnClass} onClick={() => createFolder(colUid)} style={{ padding: "1px 6px", fontSize: 10 }}>OK</button>
                </div>
              )}

              {/* New request form */}
              {newReqParent === col.id && (
                <div style={{ display: "flex", gap: 4, padding: "2px 8px 4px 32px" }}>
                  <input value={newReqName} onChange={(e) => setNewReqName(e.target.value)}
                    placeholder="Nombre request..." style={{ ...inputStyle, padding: "2px 6px" }}
                    onKeyDown={(e) => e.key === "Enter" && createRequest(colUid)} autoFocus />
                  <button className={btnClass} onClick={() => createRequest(colUid)} style={{ padding: "1px 6px", fontSize: 10 }}>OK</button>
                </div>
              )}

              {/* Expanded contents */}
              {isOpen && loaded && (
                <div>
                  {loaded.folders.map((f) => renderFolder(f, colUid, 1))}
                  {loaded.requests.map((r) => renderRequest(r, colUid, 1))}
                  {loaded.folders.length === 0 && loaded.requests.length === 0 && (
                    <div style={{ color: "var(--color-text-muted)", fontSize: 11, padding: "4px 32px" }}>
                      Coleccion vacia
                    </div>
                  )}
                </div>
              )}
              {isOpen && isLoading && (
                <div style={{ color: "var(--color-text-muted)", fontSize: 11, padding: "4px 32px" }}>
                  Cargando...
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Hover styles */}
      <style>{`
        .api-tree-item:hover {
          background: var(--color-bg-hover, rgba(255,255,255,0.05));
        }
      `}</style>
    </div>
  );
}

/* ---- Helpers ---- */

function parseCollection(raw: any, id: string, uid?: string): ApiCollection {
  const items = raw.item || [];
  const folders: ApiFolder[] = [];
  const requests: ApiRequestMeta[] = [];
  for (const item of items) {
    if (item.item) {
      folders.push(parseFolder(item));
    } else if (item.request) {
      requests.push({
        id: item.id || item._postman_id || crypto.randomUUID(),
        name: item.name || "Sin nombre",
        method: item.request?.method || "GET",
      });
    }
  }
  return { id, uid, name: raw.info?.name || "Sin nombre", folders, requests };
}

function parseFolder(item: any): ApiFolder {
  const folders: ApiFolder[] = [];
  const requests: ApiRequestMeta[] = [];
  for (const child of item.item || []) {
    if (child.item) {
      folders.push(parseFolder(child));
    } else if (child.request) {
      requests.push({
        id: child.id || child._postman_id || crypto.randomUUID(),
        name: child.name || "Sin nombre",
        method: child.request?.method || "GET",
      });
    }
  }
  return {
    id: item.id || item._postman_id || crypto.randomUUID(),
    name: item.name || "Sin nombre",
    folders, requests,
  };
}

function findRequest(items: any[], reqId: string): any {
  for (const item of items) {
    if ((item.id || item._postman_id) === reqId && item.request) return item;
    if (item.item) {
      const found = findRequest(item.item, reqId);
      if (found) return found;
    }
  }
  return null;
}

function buildUrl(urlObj: any): string {
  if (!urlObj) return "";
  if (typeof urlObj === "string") return urlObj;
  return urlObj.raw || "";
}

function extractParams(urlObj: any): Array<{ key: string; value: string; enabled: boolean }> {
  if (!urlObj || typeof urlObj === "string") return [];
  return (urlObj.query || []).map((q: any) => ({
    key: q.key || "", value: q.value || "", enabled: !q.disabled,
  }));
}

function parseBody(body: any): { mode: "none" | "raw" | "json" | "form-urlencoded"; content: string } {
  if (!body) return { mode: "none", content: "" };
  if (body.mode === "raw") {
    const isJson = body.options?.raw?.language === "json" || (body.raw && body.raw.trim().startsWith("{"));
    return { mode: isJson ? "json" : "raw", content: body.raw || "" };
  }
  if (body.mode === "urlencoded") {
    return {
      mode: "form-urlencoded",
      content: (body.urlencoded || []).map((p: any) => `${p.key}=${p.value}`).join("&"),
    };
  }
  return { mode: "none", content: "" };
}

function parseAuth(auth: any): {
  type: "none" | "bearer" | "basic" | "apikey";
  token?: string; username?: string; password?: string; apiKey?: string; apiKeyHeader?: string;
} {
  if (!auth) return { type: "none" };
  if (auth.type === "bearer") {
    const token = (auth.bearer || []).find((b: any) => b.key === "token");
    return { type: "bearer", token: token?.value || "" };
  }
  if (auth.type === "basic") {
    const username = (auth.basic || []).find((b: any) => b.key === "username");
    const password = (auth.basic || []).find((b: any) => b.key === "password");
    return { type: "basic", username: username?.value || "", password: password?.value || "" };
  }
  if (auth.type === "apikey") {
    const key = (auth.apikey || []).find((b: any) => b.key === "value");
    const header = (auth.apikey || []).find((b: any) => b.key === "key");
    return { type: "apikey", apiKey: key?.value || "", apiKeyHeader: header?.value || "" };
  }
  return { type: "none" };
}
