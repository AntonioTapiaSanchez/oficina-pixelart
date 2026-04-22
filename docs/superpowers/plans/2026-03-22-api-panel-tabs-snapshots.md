# API Panel: Tabs, Snapshots & Sidebar — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add multi-tab request editing, response snapshot saving with auto-docs, and sidebar readability improvements to the API panel.

**Architecture:** Three sequential features. Feature 1 (sidebar) is cosmetic. Feature 2 (tabs) restructures the store from single-request to multi-tab. Feature 3 (snapshots) adds server-side persistence for saved responses with auto-generated API documentation. The server uses `.claude/oficina/` as the project-scoped data directory (existing pattern from `office-config.ts`).

**Tech Stack:** React 19, Zustand 5 (persist), Express 5, TypeScript, Lucide React icons, CSS variables.

**Spec:** `docs/superpowers/specs/2026-03-22-api-panel-tabs-snapshots-design.md`

---

## File Map

| File | Action | Responsibility |
|------|--------|---------------|
| `client/src/styles/global.css` | Modify | Add HTTP method color CSS variables to both themes |
| `client/src/components/ApiCollectionTree.tsx` | Modify | Lucide icons, wrapping names, CSS var colors, tab-open logic |
| `client/src/components/ApiRequestEditor.tsx` | Modify | Receive tab as props, CSS var colors, "Guardados" tab, change detection |
| `client/src/components/ApiResponseViewer.tsx` | Modify | Receive response as props, "Guardar" button + save form |
| `client/src/components/ApiPanel.tsx` | Modify | Tab bar UI, empty state, fetch snapshots on mount |
| `client/src/components/ApiTabBar.tsx` | Create | Tab bar component (extracted for clarity) |
| `client/src/store.ts` | Modify | Replace active request/response with tabs array, add snapshot state |
| `shared/src/types.ts` | Modify | Add `ApiTab`, `SavedSnapshot` interfaces |
| `shared/src/schemaHash.ts` | Create | djb2 hash + JSON structure extraction |
| `server/src/postman-routes.ts` | Modify | Snapshot CRUD + import/export endpoints |
| `server/src/snapshot-docs.ts` | Create | Auto-documentation markdown generator |
| `client/src/ws-client.ts` | Modify | Update API event handlers for tab awareness |

---

## Task 1: Add HTTP Method CSS Variables

**Files:**
- Modify: `client/src/styles/global.css`

- [ ] **Step 1: Add method color variables to pixelart theme**

In `global.css`, inside `[data-theme="pixelart"]` block (around line 20-80), add after the existing color variables:

```css
  /* HTTP method colors */
  --color-method-get: #4ade80;
  --color-method-post: #60a5fa;
  --color-method-put: #f59e0b;
  --color-method-patch: #fbbf24;
  --color-method-delete: #ef4444;
  --color-method-options: #a78bfa;
  --color-method-head: #94a3b8;
```

- [ ] **Step 2: Add method color variables to dark-minimal theme**

Inside `[data-theme="dark-minimal"]` block (around line 100-160), add:

```css
  /* HTTP method colors */
  --color-method-get: #a6e3a1;
  --color-method-post: #89dceb;
  --color-method-put: #fab387;
  --color-method-patch: #f9e2af;
  --color-method-delete: #f38ba8;
  --color-method-options: #cba6f7;
  --color-method-head: #a6adc8;
```

- [ ] **Step 3: Commit**

```bash
git add client/src/styles/global.css
git commit -m "style: add HTTP method color CSS variables for both themes"
```

---

## Task 2: Sidebar Folder Names & Icons

**Files:**
- Modify: `client/src/components/ApiCollectionTree.tsx`

- [ ] **Step 1: Replace imports and METHOD_COLORS**

At the top of `ApiCollectionTree.tsx`, add Lucide imports and replace the hardcoded `METHOD_COLORS`:

```typescript
import { FolderClosed, FolderOpen, Package, Loader2, ChevronDown, ChevronRight, Trash2 } from "lucide-react";

const METHOD_COLORS: Record<string, string> = {
  GET: "var(--color-method-get)",
  POST: "var(--color-method-post)",
  PUT: "var(--color-method-put)",
  PATCH: "var(--color-method-patch)",
  DELETE: "var(--color-method-delete)",
  OPTIONS: "var(--color-method-options)",
  HEAD: "var(--color-method-head)",
};
```

- [ ] **Step 2: Update renderFolder — icons + wrapping names**

Replace the `renderFolder` function's inner JSX. Key changes:
- Replace `"▾"` / `"▸"` with `<ChevronDown size={12} />` / `<ChevronRight size={12} />`
- Replace `📁` emoji with `<FolderClosed size={14} />` (or `<FolderOpen>` when expanded)
- Change name span: remove `whiteSpace: "nowrap"`, add `wordBreak: "break-word"`, `lineHeight: 1.3`
- Add `title={folder.name}` on the name span

```tsx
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
      >
        <span style={{ color: "var(--color-text-muted)", marginTop: 2, flexShrink: 0 }}>
          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </span>
        <span style={{ color: "var(--color-warning)", flexShrink: 0, marginTop: 1 }}>
          {isOpen ? <FolderOpen size={14} /> : <FolderClosed size={14} />}
        </span>
        <span
          title={folder.name}
          style={{
            flex: 1, color: "var(--color-text-primary)",
            wordBreak: "break-word", lineHeight: 1.3,
          }}
        >
          {folder.name}
        </span>
        <span style={{ color: "var(--color-text-muted)", fontSize: 10, flexShrink: 0, marginTop: 2 }}>{totalItems}</span>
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
```

- [ ] **Step 3: Update renderRequest — method CSS vars + wrapping name**

```tsx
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
    >
      <span style={{
        color, fontWeight: 700, fontSize: 9, minWidth: 32,
        textAlign: "center", padding: "1px 4px",
        background: `color-mix(in srgb, ${color} 15%, transparent)`, borderRadius: 3,
        flexShrink: 0, marginTop: 2,
      }}>
        {method}
      </span>
      <span
        title={req.name}
        style={{
          flex: 1, color: "var(--color-text-primary)",
          wordBreak: "break-word", lineHeight: 1.3,
        }}
      >
        {req.name}
      </span>
    </div>
  );
};
```

- [ ] **Step 4: Update collection header — replace emoji + loading icons**

Replace the collection header row: `📦` → `<Package size={14} />`, `⏳` → `<Loader2 size={12} className="spin" />`, chevrons → Lucide. Apply same wrapping name style.

```tsx
<span style={{ color: "var(--color-text-muted)", marginTop: 2, flexShrink: 0 }}>
  {isLoading ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} /> : isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
</span>
<span style={{ color: "var(--color-info)", flexShrink: 0, marginTop: 1 }}>
  <Package size={14} />
</span>
<span
  title={col.name}
  style={{
    flex: 1, color: "var(--color-text-primary)",
    wordBreak: "break-word", lineHeight: 1.3, fontWeight: 600,
  }}
>
  {col.name}
</span>
```

- [ ] **Step 5: Add Lucide FolderOpen import**

Make sure `FolderOpen` is in the import list (already added in step 1, but verify).

- [ ] **Step 6: Visually verify sidebar**

Run: `npm run dev` and check:
- Long folder names wrap correctly
- Icons are Lucide (no emoji)
- Method badges use theme colors
- Hover tooltip shows on long names

- [ ] **Step 7: Commit**

```bash
git add client/src/components/ApiCollectionTree.tsx
git commit -m "fix: sidebar folder names wrap + Lucide icons + CSS var method colors"
```

---

## Task 3: Add ApiTab Type to Shared

**Files:**
- Modify: `shared/src/types.ts`

- [ ] **Step 1: Add ApiTab interface**

After the `ApiEnvironment` interface (around line 240), add:

```typescript
export interface ApiTab {
  id: string;
  requestId: string;
  collectionUid: string;
  request: ApiRequest;
  originalRequest: ApiRequest;
  response: ApiResponse | null;
  error: string | null;
  sending: boolean;
  dirty: boolean;
}
```

- [ ] **Step 2: Add SavedSnapshot interface**

```typescript
export interface SavedSnapshot {
  id: string;
  name: string;
  description?: string;
  requestId: string;
  collectionUid: string;
  version: number;
  savedAt: string;
  updatedAt: string;
  updatedBy?: string;
  schemaHash: string;
  request: ApiRequest;
  response: ApiResponse;
}
```

- [ ] **Step 3: Build shared to verify**

Run: `npm run build -w shared`
Expected: clean build, no errors

- [ ] **Step 4: Commit**

```bash
git add shared/src/types.ts
git commit -m "feat: add ApiTab and SavedSnapshot types to shared"
```

---

## Task 4: Create Schema Hash Utility

**Files:**
- Create: `shared/src/schemaHash.ts`
- Modify: `shared/src/index.ts` — re-export

- [ ] **Step 1: Write schemaHash.ts**

```typescript
/**
 * Extract JSON structure (keys + types) and compute djb2 hash.
 * Used to detect when an API response schema changes.
 */

export function extractStructure(value: unknown, depth = 0, maxDepth = 10): string {
  if (depth > maxDepth) return "...";
  if (value === null) return "null";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return `[${extractStructure(value[0], depth + 1, maxDepth)}]`;
  }
  const t = typeof value;
  if (t !== "object") return t; // "string", "number", "boolean"
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const fields = keys.map((k) => `${k}:${extractStructure(obj[k], depth + 1, maxDepth)}`);
  return `{${fields.join(",")}}`;
}

export function djb2Hash(str: string): string {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

export function computeSchemaHash(responseBody: string): string {
  try {
    const parsed = JSON.parse(responseBody);
    const structure = extractStructure(parsed);
    return djb2Hash(structure);
  } catch {
    // Non-JSON response — hash the raw content type indicator
    return djb2Hash("raw:non-json");
  }
}
```

- [ ] **Step 2: Re-export from shared/src/index.ts**

Add to the exports in `shared/src/index.ts`:

```typescript
export { computeSchemaHash, extractStructure, djb2Hash } from "./schemaHash.js";
```

- [ ] **Step 3: Build shared**

Run: `npm run build -w shared`
Expected: clean build

- [ ] **Step 4: Commit**

```bash
git add shared/src/schemaHash.ts shared/src/index.ts
git commit -m "feat: add schema hash utility for API response structure comparison"
```

---

## Task 5: Refactor Store — Tabs Replace Single Active Request

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Update imports**

Add `ApiTab` to the import from `@oficina/shared`:

```typescript
import type { ApiCollection, ApiRequest, ApiResponse, ApiEnvironment, ApiTab, SavedSnapshot } from "@oficina/shared";
```

- [ ] **Step 2: Replace API state properties in the OfficeStore interface**

Find the `// API Panel` section (around line 255). Replace:

```typescript
  apiActiveRequest: ApiRequest | null;
  apiActiveResponse: ApiResponse | null;
  ...
  setApiActiveRequest: (request: ApiRequest | null) => void;
  setApiActiveResponse: (response: ApiResponse | null) => void;
```

With:

```typescript
  // API Panel
  apiCollections: ApiCollection[];
  apiTabs: ApiTab[];
  apiActiveTabId: string | null;
  apiEnvironments: ApiEnvironment[];
  apiSelectedEnvId: string | null;
  apiLocalOverrides: Record<string, string>;
  apiLoading: boolean;
  apiSavedSnapshots: SavedSnapshot[];
  setApiCollections: (collections: ApiCollection[]) => void;
  addApiTab: (tab: ApiTab) => void;
  removeApiTab: (id: string) => void;
  setActiveApiTab: (id: string | null) => void;
  updateApiTab: (id: string, partial: Partial<ApiTab>) => void;
  setApiEnvironments: (envs: ApiEnvironment[]) => void;
  setApiSelectedEnvId: (id: string | null) => void;
  setApiLocalOverrides: (overrides: Record<string, string>) => void;
  setApiLoading: (loading: boolean) => void;
  setApiSavedSnapshots: (snapshots: SavedSnapshot[]) => void;
```

- [ ] **Step 3: Update the store implementation**

In the `create<OfficeStore>()` body, replace the API initial state and setters:

```typescript
      // API Panel
      apiCollections: [],
      apiTabs: [],
      apiActiveTabId: null,
      apiEnvironments: [],
      apiSelectedEnvId: null,
      apiLocalOverrides: {},
      apiLoading: false,
      apiSavedSnapshots: [],
      setApiCollections: (collections) => set({ apiCollections: collections }),
      addApiTab: (tab) => set((s) => {
        const tabs = s.apiTabs.length >= 10
          ? [...s.apiTabs.slice(1), tab]  // drop oldest if at limit
          : [...s.apiTabs, tab];
        return { apiTabs: tabs, apiActiveTabId: tab.id };
      }),
      removeApiTab: (id) => set((s) => {
        const tabs = s.apiTabs.filter((t) => t.id !== id);
        const activeId = s.apiActiveTabId === id
          ? (tabs.length > 0 ? tabs[tabs.length - 1].id : null)
          : s.apiActiveTabId;
        return { apiTabs: tabs, apiActiveTabId: activeId };
      }),
      setActiveApiTab: (id) => set({ apiActiveTabId: id }),
      updateApiTab: (id, partial) => set((s) => ({
        apiTabs: s.apiTabs.map((t) => t.id === id ? { ...t, ...partial } : t),
      })),
      setApiEnvironments: (envs) => set({ apiEnvironments: envs }),
      setApiSelectedEnvId: (id) => set({ apiSelectedEnvId: id }),
      setApiLocalOverrides: (overrides) => set({ apiLocalOverrides: overrides }),
      setApiLoading: (loading) => set({ apiLoading: loading }),
      setApiSavedSnapshots: (snapshots) => set({ apiSavedSnapshots: snapshots }),
```

- [ ] **Step 4: Update partialize**

Add tab persistence (excluding response/error/sending to avoid localStorage bloat):

```typescript
      partialize: (state) => ({
        projectPath: state.projectPath,
        projectName: state.projectName,
        showCity: state.showCity,
        hiddenProjects: state.hiddenProjects,
        activeSidebarSection: state.activeSidebarSection,
        openFiles: state.openFiles,
        activeOpenFile: state.activeOpenFile,
        theme: state.theme,
        voiceConfig: state.voiceConfig,
        apiActiveTabId: state.apiActiveTabId,
        apiTabs: state.apiTabs.map((t) => ({
          ...t,
          response: null,
          error: null,
          sending: false,
        })),
      }),
```

- [ ] **Step 5: Update migration**

Bump version to 5 and add migration:

```typescript
      version: 5,
      ...
      if (version < 5) {
        state.apiTabs = [];
        state.apiActiveTabId = null;
        // Clean up old fields
        delete (state as any).apiActiveRequest;
        delete (state as any).apiActiveResponse;
      }
```

- [ ] **Step 6: Search and fix all store references to removed fields**

Run: `grep -rn "apiActiveRequest\|apiActiveResponse\|setApiActiveRequest\|setApiActiveResponse" client/src/`

Update all files that reference these — they will be fixed in subsequent tasks but verify no compile errors.

- [ ] **Step 7: Commit**

```bash
git add client/src/store.ts
git commit -m "refactor: replace single active request with multi-tab system in store"
```

---

## Task 6: Create ApiTabBar Component

**Files:**
- Create: `client/src/components/ApiTabBar.tsx`

- [ ] **Step 1: Write the tab bar component**

```tsx
import { useOfficeStore } from "../store";
import { X } from "lucide-react";

const METHOD_COLORS: Record<string, string> = {
  GET: "var(--color-method-get)",
  POST: "var(--color-method-post)",
  PUT: "var(--color-method-put)",
  PATCH: "var(--color-method-patch)",
  DELETE: "var(--color-method-delete)",
  OPTIONS: "var(--color-method-options)",
  HEAD: "var(--color-method-head)",
};

export function ApiTabBar() {
  const tabs = useOfficeStore((s) => s.apiTabs);
  const activeTabId = useOfficeStore((s) => s.apiActiveTabId);
  const setActiveTab = useOfficeStore((s) => s.setActiveApiTab);
  const removeTab = useOfficeStore((s) => s.removeApiTab);
  const theme = useOfficeStore((s) => s.theme);

  if (tabs.length === 0) return null;

  return (
    <div
      style={{
        display: "flex",
        gap: 2,
        overflowX: "auto",
        flexShrink: 0,
        borderBottom: "1px solid var(--color-border-default)",
        padding: "0 8px",
        scrollbarWidth: "thin",
      }}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const method = tab.request.method.toUpperCase();
        const color = METHOD_COLORS[method] || "var(--color-method-head)";
        return (
          <div
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "6px 10px",
              cursor: "pointer",
              fontSize: "var(--font-size-xs)",
              borderBottom: isActive ? "2px solid var(--color-accent)" : "2px solid transparent",
              opacity: isActive ? 1 : 0.6,
              whiteSpace: "nowrap",
              maxWidth: 200,
              flexShrink: 0,
            }}
            className="api-tree-item"
          >
            <span style={{ color, fontWeight: 700, fontSize: 9 }}>{method}</span>
            <span
              style={{
                color: "var(--color-text-primary)",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {tab.request.name}
            </span>
            {tab.dirty && (
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--color-warning)", flexShrink: 0 }} />
            )}
            <button
              onClick={(e) => { e.stopPropagation(); removeTab(tab.id); }}
              style={{
                background: "none",
                border: "none",
                color: "var(--color-text-muted)",
                cursor: "pointer",
                padding: 0,
                display: "flex",
                flexShrink: 0,
              }}
              title="Cerrar pestaña"
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
      {tabs.length >= 8 && (
        <span style={{ color: "var(--color-warning)", fontSize: 10, alignSelf: "center", padding: "0 8px", flexShrink: 0 }}>
          {tabs.length}/10
        </span>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/ApiTabBar.tsx
git commit -m "feat: create ApiTabBar component for multi-tab request navigation"
```

---

## Task 7: Update ApiPanel — Tab Bar + Empty State

**Files:**
- Modify: `client/src/components/ApiPanel.tsx`

- [ ] **Step 1: Rewrite ApiPanel to use tabs**

```tsx
import { useEffect } from "react";
import { useOfficeStore } from "../store";
import { ApiCollectionTree } from "./ApiCollectionTree";
import { ApiRequestEditor } from "./ApiRequestEditor";
import { ApiTabBar } from "./ApiTabBar";
import { panelStyle } from "../styles/themeStyles";

export function ApiPanel() {
  const theme = useOfficeStore((s) => s.theme);
  const setCollections = useOfficeStore((s) => s.setApiCollections);
  const setEnvironments = useOfficeStore((s) => s.setApiEnvironments);
  const setLoading = useOfficeStore((s) => s.setApiLoading);
  const tabs = useOfficeStore((s) => s.apiTabs);
  const activeTabId = useOfficeStore((s) => s.apiActiveTabId);
  const loading = useOfficeStore((s) => s.apiLoading);
  const [configured, setConfigured] = useState(true);

  const activeTab = tabs.find((t) => t.id === activeTabId) || null;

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
        ]);
      })
      .then((results) => {
        if (!results) return;
        const [colData, envData] = results;
        setCollections(colData.collections || []);
        setEnvironments(envData.environments || []);
      })
      .catch((err) => console.error("[api-panel]", err))
      .finally(() => setLoading(false));
  }, []);

  if (!configured) {
    return (
      <div style={{ ...panelStyle(theme), display: "flex", alignItems: "center", justifyContent: "center", height: "100%" }}>
        <div style={{ color: "var(--color-text-muted)", textAlign: "center" }}>
          <div style={{ fontSize: "var(--font-size-lg)", marginBottom: 8 }}>POSTMAN_API_KEY no configurada</div>
          <div style={{ fontSize: "var(--font-size-sm)" }}>Agrega la variable de entorno para conectar con Postman</div>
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
```

Note: Add missing `import { useState } from "react"` at the top (already present in current file but may need `useEffect` alongside).

- [ ] **Step 2: Commit**

```bash
git add client/src/components/ApiPanel.tsx
git commit -m "feat: integrate tab bar and tab-based routing in ApiPanel"
```

---

## Task 8: Update ApiCollectionTree — Open Tabs Instead of Setting Active Request

**Files:**
- Modify: `client/src/components/ApiCollectionTree.tsx`

- [ ] **Step 1: Replace setActiveRequest with addApiTab/setActiveApiTab**

Change the store hooks at the top of the component:

```typescript
// Remove:
const setActiveRequest = useOfficeStore((s) => s.setApiActiveRequest);

// Add:
const tabs = useOfficeStore((s) => s.apiTabs);
const addTab = useOfficeStore((s) => s.addApiTab);
const setActiveTab = useOfficeStore((s) => s.setActiveApiTab);
```

- [ ] **Step 2: Update loadRequest to open/activate tab**

Replace the `loadRequest` function. Key change: check if a tab with that `requestId` already exists. If yes, activate it. If no, create a new tab.

```typescript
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
        originalRequest: JSON.parse(JSON.stringify(request)), // deep clone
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
```

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ApiCollectionTree.tsx
git commit -m "feat: sidebar opens/activates tabs instead of setting single active request"
```

---

## Task 9: Update ApiRequestEditor — Props-Based Tab

**Files:**
- Modify: `client/src/components/ApiRequestEditor.tsx`

- [ ] **Step 1: Change component to accept tab prop**

The component now receives the active tab as a prop instead of reading `apiActiveRequest` from the store.

Change the signature and remove store reads for active request/response:

```typescript
import type { ApiTab } from "@oficina/shared";

export function ApiRequestEditor({ tab }: { tab: ApiTab }) {
  const theme = useOfficeStore((s) => s.theme);
  const updateTab = useOfficeStore((s) => s.updateApiTab);
  const selectedEnvId = useOfficeStore((s) => s.apiSelectedEnvId);
  const environments = useOfficeStore((s) => s.apiEnvironments);
  const localOverrides = useOfficeStore((s) => s.apiLocalOverrides);

  const [editorTab, setEditorTab] = useState<Tab>("headers");

  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn";

  const activeRequest = tab.request;
  const response = tab.response;

  const update = (partial: Partial<ApiRequest>) => {
    const newRequest = { ...activeRequest, ...partial };
    const dirty = JSON.stringify(newRequest) !== JSON.stringify(tab.originalRequest);
    updateTab(tab.id, { request: newRequest, dirty });
  };
```

- [ ] **Step 2: Update METHOD_COLORS to CSS variables**

Replace the hardcoded hex map at the top of the file:

```typescript
const METHOD_COLORS: Record<string, string> = {
  GET: "var(--color-method-get)",
  POST: "var(--color-method-post)",
  PUT: "var(--color-method-put)",
  PATCH: "var(--color-method-patch)",
  DELETE: "var(--color-method-delete)",
  OPTIONS: "var(--color-method-options)",
  HEAD: "var(--color-method-head)",
};
```

- [ ] **Step 3: Update send function**

Replace `setResponse(...)` with `updateTab(tab.id, { response: ... })`. Replace `setSending(...)` with `updateTab(tab.id, { sending: ... })`. Remove local `sending` and `error` state — use `tab.sending` and `tab.error` instead.

Key changes in `send`:

```typescript
  const send = async () => {
    updateTab(tab.id, { sending: true, response: null, error: null });
    try {
      // ... existing URL building logic using activeRequest ...

      const res = await fetch("/api/postman/request/send", { ... });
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
```

- [ ] **Step 4: Update response viewer call**

Replace `{response && <ApiResponseViewer />}` with passing the response as prop:

```tsx
{tab.response && <ApiResponseViewer response={tab.response} />}
```

And for error display, use `tab.error` instead of local state:

```tsx
{tab.error && (
  <div style={{ ... }}>Error: {tab.error}</div>
)}
```

- [ ] **Step 5: Rename local tab state to avoid conflict**

The existing `const [tab, setTab] = useState<Tab>("headers")` conflicts with the `tab` prop. Rename to `editorTab` / `setEditorTab`.

- [ ] **Step 6: Commit**

```bash
git add client/src/components/ApiRequestEditor.tsx
git commit -m "refactor: ApiRequestEditor receives tab prop, uses updateTab for state"
```

---

## Task 10: Update ApiResponseViewer — Props-Based

**Files:**
- Modify: `client/src/components/ApiResponseViewer.tsx`

- [ ] **Step 1: Change to receive response as prop**

```typescript
import type { ApiResponse } from "@oficina/shared";

export function ApiResponseViewer({ response }: { response: ApiResponse }) {
  const theme = useOfficeStore((s) => s.theme);
  const [tab, setTab] = useState<RespTab>("body");

  const btnClass = theme === "pixelart" ? "rpg-btn-beige" : "dm-btn-sm dm-btn";
  const color = statusColor(response.status);

  // ... rest of component unchanged, just remove the store read for response
```

Remove:
```typescript
const response = useOfficeStore((s) => s.apiActiveResponse);
if (!response) return null;
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/ApiResponseViewer.tsx
git commit -m "refactor: ApiResponseViewer receives response as prop"
```

---

## Task 11: Update ws-client.ts — Tab-Aware API Events

**Files:**
- Modify: `client/src/ws-client.ts`

- [ ] **Step 1: Update api:request-completed handler**

The current handler (lines 863-870) just logs. No functional changes needed beyond awareness. If there is logic that sets `apiActiveResponse`, update it to find the matching tab. Currently it only logs, so the change is minimal:

```typescript
case "api:request-completed": {
  const apiData = data as any;
  console.log(`[api] Request completed: ${apiData.status} (${apiData.duration}ms)`);
  // Tab-specific updates are handled by ApiRequestEditor's send() function directly
  break;
}
```

- [ ] **Step 2: Commit**

```bash
git add client/src/ws-client.ts
git commit -m "refactor: update ws-client API event handlers for tab awareness"
```

---

## Task 12: Verify Multi-Tab System End-to-End

- [ ] **Step 1: Build all packages**

Run: `npm run build`
Expected: clean build, no TypeScript errors

- [ ] **Step 2: Manual testing**

Run: `npm run dev`
Test:
1. Open a request from sidebar → tab appears
2. Open a second request → second tab appears
3. Click between tabs → state preserved (URL, params, etc.)
4. Close a tab → removed, adjacent tab activates
5. Navigate to another sidebar section (git, monitor) and back to API → tabs preserved
6. Modify a request param → dirty dot appears on tab
7. Open same request again from sidebar → existing tab activates (no duplicate)

- [ ] **Step 3: Commit any fixes**

---

---

## Task 14: Server Snapshot Routes

**Files:**
- Modify: `server/src/postman-routes.ts`

- [ ] **Step 1: Add snapshot file helpers**

At the top of the file, add imports and helper functions:

```typescript
import { readFile, writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { getState } from "./state.js";

const SNAPSHOTS_DIR = ".claude/oficina";
const SNAPSHOTS_FILE = "api-snapshots.json";

async function getSnapshotsPath(): Promise<string | null> {
  const state = getState();
  if (!state) return null;
  const projectPath = state.path; // ProjectState.path — NOT defaultProjectPath
  const dir = join(projectPath, SNAPSHOTS_DIR);
  await mkdir(dir, { recursive: true });
  return join(dir, SNAPSHOTS_FILE);
}

async function readSnapshots(): Promise<SavedSnapshot[]> {
  const path = await getSnapshotsPath();
  if (!path) return [];
  try {
    const data = await readFile(path, "utf-8");
    return JSON.parse(data);
  } catch {
    return [];
  }
}

async function writeSnapshots(snapshots: SavedSnapshot[]): Promise<void> {
  const path = await getSnapshotsPath();
  if (!path) return;
  await writeFile(path, JSON.stringify(snapshots, null, 2), "utf-8");
}
```

- [ ] **Step 2: Add CRUD routes**

Add these routes to the existing router:

```typescript
// IMPORTANT: Named routes BEFORE parameterized routes to avoid :id matching "export"/"import"

// GET /api/postman/snapshots/export — download all as JSON
router.get("/api/postman/snapshots/export", async (_req, res) => {
  const snapshots = await readSnapshots();
  res.setHeader("Content-Disposition", "attachment; filename=api-snapshots.json");
  res.json(snapshots);
});

// POST /api/postman/snapshots/import — upload JSON, merge by requestId
router.post("/api/postman/snapshots/import", async (req, res) => {
  const incoming = req.body as SavedSnapshot[];
  if (!Array.isArray(incoming)) {
    return res.status(400).json({ error: "Expected array of snapshots" });
  }
  const existing = await readSnapshots();
  const byId = new Map(existing.map((s) => [s.id, s]));

  let added = 0, updated = 0, skipped = 0;
  for (const snap of incoming) {
    const local = byId.get(snap.id);
    if (!local) {
      existing.push(snap);
      added++;
    } else if (new Date(snap.updatedAt) > new Date(local.updatedAt)) {
      const idx = existing.findIndex((s) => s.id === snap.id);
      if (idx >= 0) existing[idx] = snap;
      updated++;
    } else {
      skipped++;
    }
  }
  await writeSnapshots(existing);
  res.json({ added, updated, skipped, total: existing.length });
});

// GET /api/postman/snapshots — list all
router.get("/api/postman/snapshots", async (_req, res) => {
  const snapshots = await readSnapshots();
  res.json({ snapshots });
});

// POST /api/postman/snapshots — save or update
router.post("/api/postman/snapshots", async (req, res) => {
  const snapshot = req.body as SavedSnapshot;
  if (!snapshot.id || !snapshot.requestId) {
    return res.status(400).json({ error: "Missing id or requestId" });
  }
  const snapshots = await readSnapshots();
  const idx = snapshots.findIndex((s) => s.id === snapshot.id);
  if (idx >= 0) {
    snapshots[idx] = snapshot;
  } else {
    snapshots.push(snapshot);
  }
  await writeSnapshots(snapshots);

  // Trigger auto-doc generation
  try {
    const { generateSnapshotDoc } = await import("./snapshot-docs.js");
    await generateSnapshotDoc(snapshot);
  } catch (err) {
    console.error("[snapshots] doc generation error", err);
  }

  res.json({ snapshot });
});

// DELETE /api/postman/snapshots/:id
router.delete("/api/postman/snapshots/:id", async (req, res) => {
  const snapshots = await readSnapshots();
  const filtered = snapshots.filter((s) => s.id !== req.params.id);
  await writeSnapshots(filtered);
  res.json({ deleted: true });
});
```

Note: export and import routes are defined ABOVE the parameterized routes to prevent `:id` from matching "export"/"import".

- [ ] **Step 3: Add SavedSnapshot import to file**

```typescript
import type { SavedSnapshot } from "@oficina/shared";
```

- [ ] **Step 4: Commit**

```bash
git add server/src/postman-routes.ts
git commit -m "feat: add snapshot CRUD and import/export server endpoints"
```

---

## Task 15: Create Auto-Documentation Generator

**Files:**
- Create: `server/src/snapshot-docs.ts`

- [ ] **Step 1: Write the doc generator**

```typescript
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { getState } from "./state.js";
import type { SavedSnapshot, ApiRequest } from "@oficina/shared";

const DOCS_BASE = ".claude/oficina/api-docs";

function sanitizeName(name: string): string {
  return name.replace(/[/\\:*?"<>|]/g, "-").replace(/\s+/g, "-").toLowerCase();
}

function extractResponseStructure(body: string, indent = 0): string {
  try {
    const parsed = JSON.parse(body);
    return describeValue(parsed, indent);
  } catch {
    return `${" ".repeat(indent)}_raw text response_`;
  }
}

function describeValue(val: unknown, indent: number): string {
  const pad = " ".repeat(indent);
  if (val === null) return `${pad}null`;
  if (Array.isArray(val)) {
    if (val.length === 0) return `${pad}(empty array)`;
    return `${pad}(array)\n${describeValue(val[0], indent + 2)}`;
  }
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>;
    return Object.entries(obj)
      .map(([k, v]) => {
        const type = Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
        if (type === "object" || type === "array") {
          return `${pad}- \`${k}\` (${type})\n${describeValue(v, indent + 2)}`;
        }
        return `${pad}- \`${k}\` (${type})`;
      })
      .join("\n");
  }
  return `${pad}(${typeof val})`;
}

function buildParamsTable(req: ApiRequest): string {
  if (req.params.length === 0) return "_Sin parametros_";
  const pathParams = new Set((req.url.match(/:(\w+)/g) || []).map((m) => m.slice(1)));
  const rows = req.params
    .filter((p) => p.key)
    .map((p) => {
      const loc = pathParams.has(p.key) ? "path" : "query";
      const required = loc === "path" ? "si" : "no";
      return `| ${p.key} | ${loc} | ${required} | \`${p.value || ""}\` |`;
    });
  return `| Nombre | Ubicacion | Requerido | Ejemplo |\n|--------|-----------|-----------|--------|\n${rows.join("\n")}`;
}

function buildHeadersTable(req: ApiRequest): string {
  const headers = req.headers.filter((h) => h.key && h.enabled);
  if (headers.length === 0) return "_Sin headers adicionales_";
  const rows = headers.map((h) => `| ${h.key} | \`${h.value}\` |`);
  return `| Header | Valor |\n|--------|-------|\n${rows.join("\n")}`;
}

export async function generateSnapshotDoc(snapshot: SavedSnapshot): Promise<void> {
  const state = getState();
  if (!state) return;
  const projectPath = state.path;

  const collectionName = sanitizeName(snapshot.collectionUid);
  const requestName = sanitizeName(snapshot.request.name);
  const fileName = `${snapshot.requestId.slice(0, 8)}-${requestName}.md`;
  const dir = join(projectPath, DOCS_BASE, collectionName);
  await mkdir(dir, { recursive: true });

  const req = snapshot.request;
  const authType = req.auth.type === "none" ? "Ninguna" :
    req.auth.type === "bearer" ? "Bearer Token" :
    req.auth.type === "basic" ? "Basic Auth" : "API Key";

  const content = `# ${req.method.toUpperCase()} ${req.url}

## Endpoint
- **Metodo:** ${req.method.toUpperCase()}
- **URL:** ${req.url}
- **Autenticacion:** ${authType}

## Parametros
${buildParamsTable(req)}

## Headers
${buildHeadersTable(req)}

## Respuesta (${snapshot.response.status} ${snapshot.response.statusText})
### Estructura
${extractResponseStructure(snapshot.response.body)}

### Guardado: "${snapshot.name}"
> Version ${snapshot.version} — ${snapshot.updatedAt}${snapshot.updatedBy ? ` por ${snapshot.updatedBy}` : ""}

---
_Generado automaticamente por Oficina Pixelart_
`;

  await writeFile(join(dir, fileName), content, "utf-8");
}
```

- [ ] **Step 2: Commit**

```bash
git add server/src/snapshot-docs.ts
git commit -m "feat: add auto-documentation generator for API snapshots"
```

---

## Task 16: Update ApiResponseViewer — Save Button

**Files:**
- Modify: `client/src/components/ApiResponseViewer.tsx`

- [ ] **Step 1: Add save functionality**

Add a "Guardar" button and inline save form to the response viewer. The component now needs additional props:

```typescript
import type { ApiResponse, ApiRequest, ApiTab } from "@oficina/shared";
import { Save } from "lucide-react";
import { computeSchemaHash } from "@oficina/shared";

export function ApiResponseViewer({
  response,
  tab,
  onSnapshotSaved,
}: {
  response: ApiResponse;
  tab: ApiTab;
  onSnapshotSaved?: () => void;
}) {
  const theme = useOfficeStore((s) => s.theme);
  const [respTab, setRespTab] = useState<RespTab>("body");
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
    boxSizing: "border-box",
  };

  const saveSnapshot = async () => {
    if (!saveName.trim()) return;
    setSaving(true);
    try {
      const snapshot = {
        id: crypto.randomUUID(),
        name: saveName.trim(),
        description: saveDesc.trim() || undefined,
        requestId: tab.requestId,
        collectionUid: tab.collectionUid,
        version: 1,
        savedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        schemaHash: computeSchemaHash(response.body),
        request: tab.request,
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

  // ... rest of component with save button added to the status bar:
```

Add to the status bar div, after the size span:

```tsx
<button
  className={btnClass}
  onClick={() => setShowSaveForm(!showSaveForm)}
  style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 4, padding: "2px 8px", fontSize: 11 }}
  title="Guardar respuesta"
>
  <Save size={12} /> Guardar
</button>
```

Add the save form right after the status bar:

```tsx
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
```

- [ ] **Step 2: Update ApiRequestEditor to pass tab prop to ApiResponseViewer**

In `ApiRequestEditor.tsx`, change the response viewer call:

```tsx
{tab.response && (
  <div style={{ flexShrink: 0, minHeight: 200, maxHeight: "40%" }}>
    <ApiResponseViewer response={tab.response} tab={tab} onSnapshotSaved={refreshSnapshots} />
  </div>
)}
```

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ApiResponseViewer.tsx client/src/components/ApiRequestEditor.tsx
git commit -m "feat: add save snapshot button and form to API response viewer"
```

---

## Task 17: Add "Guardados" Tab to Request Editor

**Files:**
- Modify: `client/src/components/ApiRequestEditor.tsx`

- [ ] **Step 1: Add "Guardados" tab to the tab bar**

Change the `Tab` type and add the tab:

```typescript
type Tab = "params" | "headers" | "body" | "auth" | "saved";
```

Add to the tab bar array:

```typescript
{ id: "saved" as Tab, label: "Guardados", badge: snapshotCount },
```

Where `snapshotCount` is computed from `apiSavedSnapshots`:

```typescript
const snapshots = useOfficeStore((s) => s.apiSavedSnapshots);
const requestSnapshots = snapshots.filter((s) => s.requestId === tab.requestId);
const snapshotCount = requestSnapshots.length;
```

- [ ] **Step 2: Add snapshot loading + display panel**

Track which snapshot is loaded in the tab (to enable update flow). Add to `ApiTab` tracking:

```typescript
// In the component, track loaded snapshot ID locally:
const [loadedSnapshotId, setLoadedSnapshotId] = useState<string | null>(null);
const loadedSnapshot = requestSnapshots.find((s) => s.id === loadedSnapshotId);
const isModifiedFromSnapshot = loadedSnapshotId && tab.dirty;
```

In the tab content section, add the "saved" tab:

```tsx
{editorTab === "saved" && (
  <SavedSnapshotsPanel
    snapshots={requestSnapshots}
    tab={tab}
    onLoad={(snapshot) => {
      updateTab(tab.id, {
        request: { ...snapshot.request },
        originalRequest: { ...snapshot.request },
        dirty: false,
      });
      setLoadedSnapshotId(snapshot.id);
    }}
    onUpdate={async (snapshot) => {
      const updated = {
        ...snapshot,
        request: tab.request,
        version: snapshot.version + 1,
        updatedAt: new Date().toISOString(),
      };
      await fetch("/api/postman/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updated),
      });
      await refreshSnapshots();
    }}
    onSaveAsNew={() => {
      // Switch to response tab and trigger save form there
      // Or show inline save form in the Guardados tab
    }}
    loadedSnapshotId={loadedSnapshotId}
    isModified={!!isModifiedFromSnapshot}
  />
)}
```

Also add a "Modificado" banner above the tab content when a loaded snapshot has been modified:

```tsx
{isModifiedFromSnapshot && loadedSnapshot && (
  <div style={{
    display: "flex", alignItems: "center", gap: 8,
    padding: "4px 10px", fontSize: "var(--font-size-xs)",
    background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.2)",
    borderRadius: 4, color: "var(--color-warning)",
  }}>
    <span>Modificado desde "{loadedSnapshot.name}" v{loadedSnapshot.version}</span>
    <button className={btnClass} onClick={() => onUpdate(loadedSnapshot)} style={{ padding: "2px 8px", fontSize: 10 }}>
      Actualizar guardado
    </button>
    <button className={btnClass} onClick={() => { /* trigger save-as-new */ }} style={{ padding: "2px 8px", fontSize: 10 }}>
      Guardar como nuevo
    </button>
  </div>
)}
```

- [ ] **Step 3: Create SavedSnapshotsPanel inline component**

Add at the bottom of the file (or inline):

```tsx
function SavedSnapshotsPanel({
  snapshots,
  tab,
  onLoad,
}: {
  snapshots: SavedSnapshot[];
  tab: ApiTab;
  onLoad: (snapshot: SavedSnapshot) => void;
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
          <div style={{ display: "flex", gap: 12, fontSize: 11, color: "var(--color-text-muted)", marginTop: 4 }}>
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
```

- [ ] **Step 4: Add snapshot fetch on mount**

In `ApiPanel.tsx`, add snapshot fetching alongside collections and environments:

```typescript
const setSnapshots = useOfficeStore((s) => s.setApiSavedSnapshots);

// In the useEffect, add to Promise.all:
fetch("/api/postman/snapshots").then((r) => r.json()),

// Then in the .then:
const [colData, envData, snapData] = results;
setCollections(colData.collections || []);
setEnvironments(envData.environments || []);
setSnapshots(snapData.snapshots || []);
```

- [ ] **Step 5: Add refreshSnapshots helper in ApiRequestEditor**

```typescript
const setSnapshots = useOfficeStore((s) => s.setApiSavedSnapshots);
const refreshSnapshots = async () => {
  try {
    const res = await fetch("/api/postman/snapshots");
    const data = await res.json();
    setSnapshots(data.snapshots || []);
  } catch (err) {
    console.error("[snapshots] refresh error", err);
  }
};
```

- [ ] **Step 6: Commit**

```bash
git add client/src/components/ApiRequestEditor.tsx client/src/components/ApiPanel.tsx
git commit -m "feat: add Guardados tab with saved snapshot list and load functionality"
```

---

## Task 18: Change Detection — Schema Hash Comparison

**Files:**
- Modify: `client/src/components/ApiRequestEditor.tsx`

- [ ] **Step 1: Add schema change detection after send**

In the `send` function, after receiving a successful response, compare the schema hash with saved snapshots:

```typescript
import { computeSchemaHash } from "@oficina/shared";

// After setting the response in updateTab, add:
const newHash = computeSchemaHash(data.body || "");
const matchingSnapshots = requestSnapshots.filter((s) => s.schemaHash !== newHash);
if (matchingSnapshots.length > 0) {
  // Store a warning in the tab for display
  updateTab(tab.id, {
    // ... response data ...
    error: null,
    sending: false,
  });
  // The warning will be displayed based on comparing hashes in render
}
```

- [ ] **Step 2: Add schema change warning in the UI**

After the response viewer, add a warning if the schema differs:

```tsx
{tab.response && requestSnapshots.length > 0 && (() => {
  const currentHash = computeSchemaHash(tab.response.body);
  const stale = requestSnapshots.filter((s) => s.schemaHash !== currentHash);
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
```

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ApiRequestEditor.tsx
git commit -m "feat: add schema change detection warning for saved snapshots"
```

---

## Task 19: Import/Export UI

**Files:**
- Modify: `client/src/components/ApiPanel.tsx`

- [ ] **Step 1: Add import/export buttons**

Add to the ApiPanel, above or below the sidebar, import/export buttons:

```tsx
import { Download, Upload } from "lucide-react";

// In the sidebar header area, add:
<div style={{ display: "flex", gap: 4, padding: "4px 8px" }}>
  <button
    className={btnClass}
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
    style={{ padding: "2px 6px", fontSize: 10, display: "flex", alignItems: "center", gap: 4 }}
    title="Exportar snapshots"
  >
    <Download size={12} /> Exportar
  </button>
  <button
    className={btnClass}
    onClick={() => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json";
      input.onchange = async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;
        const text = await file.text();
        const data = JSON.parse(text);
        const res = await fetch("/api/postman/snapshots/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const result = await res.json();
        alert(`Importado: ${result.added} nuevos, ${result.updated} actualizados, ${result.skipped} omitidos`);
        // Refresh snapshots
        const snapRes = await fetch("/api/postman/snapshots");
        const snapData = await snapRes.json();
        setSnapshots(snapData.snapshots || []);
      };
      input.click();
    }}
    style={{ padding: "2px 6px", fontSize: 10, display: "flex", alignItems: "center", gap: 4 }}
    title="Importar snapshots"
  >
    <Upload size={12} /> Importar
  </button>
</div>
```

- [ ] **Step 2: Commit**

```bash
git add client/src/components/ApiPanel.tsx
git commit -m "feat: add snapshot import/export UI buttons"
```

---

## Task 20: Final Verification

- [ ] **Step 1: Build all packages**

Run: `npm run build`
Expected: clean build

- [ ] **Step 2: Full manual test**

Test the complete flow:
1. Sidebar: folder names wrap, Lucide icons, method colors themed
2. Tabs: open multiple, switch, close, persist across navigation
3. Send request, save snapshot with name
4. Open "Guardados" tab, see saved snapshot with date/time
5. Load snapshot into editor, modify params, see "dirty" indicator
6. Export snapshots to JSON file
7. Import JSON file, verify merge summary
8. Send request, verify schema change warning if response structure differs

- [ ] **Step 3: Final commit if any fixes needed**
