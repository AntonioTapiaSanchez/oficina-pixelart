# API Panel: Tabs, Snapshots & Sidebar — Design Spec

**Date:** 2026-03-22
**Scope:** 3 features for the API panel (Postman-like client)

---

## Feature 1: Sidebar Folder Names

### Problem
Folder and collection names use `text-overflow: ellipsis` + `whiteSpace: nowrap`, making long names unreadable.

### Solution
- Change to `word-break: break-word` with `whiteSpace: normal` — names wrap to multiple lines
- Add `title` attribute for native hover tooltip
- Compact `line-height: 1.3` to limit vertical growth
- Replace emoji icons (`📁`, `📦`, `⏳`) with Lucide icons (`FolderClosed`, `Package`, `Loader2`) per UI design standards
- Replace unicode chevrons (`▾`/`▸`) with Lucide `ChevronDown`/`ChevronRight` icons
- Migrate hardcoded `METHOD_COLORS` hex values to CSS variables (both in `ApiCollectionTree.tsx` and `ApiRequestEditor.tsx`)

### Files Changed
- `client/src/components/ApiCollectionTree.tsx`
- `client/src/styles/global.css` — add `--color-method-get`, `--color-method-post`, etc. CSS variables

---

## Feature 2: Multi-Tab Request System

### Problem
Single `apiActiveRequest` + `apiActiveResponse` in the store. Switching requests or navigating away loses all state.

### Solution
Replace single active request with a tab array. Each tab holds its own complete state.

### Data Model

```typescript
interface ApiTab {
  id: string;              // uuid
  requestId: string;       // postman request id
  collectionUid: string;   // always use col.uid || col.id consistently
  request: ApiRequest;     // full request state (mutable copy)
  originalRequest: ApiRequest; // frozen copy from Postman — used to compute dirty
  response: ApiResponse | null;
  error: string | null;
  sending: boolean;
  dirty: boolean;          // true when JSON.stringify(request) !== JSON.stringify(originalRequest)
}
```

### Store Changes
- Remove: `apiActiveRequest`, `apiActiveResponse`, `setApiActiveRequest`, `setApiActiveResponse`
- Add: `apiTabs: ApiTab[]`, `apiActiveTabId: string | null`
- Add: `addApiTab(tab)`, `removeApiTab(id)`, `setActiveApiTab(id)`, `updateApiTab(id, partial)`
- Persist in `partialize`: only `apiActiveTabId` + tab metadata (id, requestId, collectionUid, request, originalRequest, dirty). **Exclude `response` from persistence** to avoid localStorage size issues (responses can be large). On reload, tabs reopen but responses are cleared — user re-sends if needed.
- Store version bump (4 → 5) with migration (clean addition: `apiTabs: []`, `apiActiveTabId: null`)

### UI: Tab Bar
- Horizontal bar above the request editor
- Each tab shows: colored method badge (GET/POST/etc) + request name + `×` close button
- Active tab has accent underline
- Overflow: horizontal scroll with subtle fade indicators
- Max 10 tabs — visual warning at 8+
- Click request in sidebar: if already has a tab, activate it; otherwise open new tab

### Behavior
- Closing a tab: if dirty, no confirmation (user can reopen from sidebar)
- Navigating away from API section and back: tabs preserved (persisted in store)
- Each tab's send/response/error state is independent
- Empty state: shown when `apiTabs.length === 0` (not when `apiActiveTabId` is null)
- Sidebar click: check existing tabs by `requestId` before fetching — activate existing tab, don't re-fetch

### Files Changed
- `shared/src/types.ts` — add `ApiTab` interface
- `client/src/store.ts` — replace active request/response with tabs
- `client/src/components/ApiPanel.tsx` — render tab bar + route to active tab, empty state when no tabs
- `client/src/components/ApiRequestEditor.tsx` — receive tab data as props instead of reading store directly
- `client/src/components/ApiResponseViewer.tsx` — receive response as prop
- `client/src/components/ApiCollectionTree.tsx` — open/activate tabs instead of setting active request
- `client/src/ws-client.ts` — update `api:request-started/completed` handlers to target correct tab by matching criteria

---

## Feature 3: Save & Load Snapshots

### Problem
No way to save API responses for later reference. Running the same request repeatedly just to see what data comes back. No shared context between team members or for agents.

### Solution
Save complete request+response snapshots with auto-documentation. Dual storage (localStorage + file). Import/export for team sharing.

### Data Model

```typescript
interface SavedSnapshot {
  id: string;              // uuid
  name: string;            // "Respuesta exitosa usuarios MX"
  description?: string;    // optional notes
  requestId: string;       // postman request ID — key for sharing
  collectionUid: string;
  version: number;         // increments on update
  savedAt: string;         // ISO date — first save
  updatedAt: string;       // ISO date — last update
  updatedBy?: string;      // alias ("Daniel", "Backend Team")
  schemaHash: string;      // hash of response JSON structure (keys + types)
  request: ApiRequest;     // full request snapshot
  response: ApiResponse;   // full response snapshot
}
```

### Save Flow
1. After receiving a response, **"Guardar"** button (Lucide: `Save`) appears in `ApiResponseViewer`
2. Click opens inline form: name (required) + description (optional)
3. Saves snapshot with auto-generated `schemaHash` from response body
4. Auto-generates documentation file (see below)

### Load Flow
1. New tab in `ApiRequestEditor`: **"Guardados"** (Lucide: `Archive`)
2. Shows list of snapshots for the current request, each displaying:
   - Name
   - Version badge ("v3")
   - **Date and time** clearly visible (e.g., "22 Mar 2026, 15:42")
   - `updatedBy` if present
3. Click loads: URL, method, params, headers, body, auth → editable in the editor
4. Saved response displayed below
5. If user modifies any field: **"Modificado"** indicator appears with options:
   - "Actualizar guardado" (increments version)
   - "Guardar como nuevo"

### Change Detection — Two Layers

| Layer | Detects | How | When |
|-------|---------|-----|------|
| Request (Postman) | URL, params, headers, body, auth changes | Re-fetch collection, compare vs snapshot | When opening a request that has snapshots |
| Response (execution) | Response structure changes | Compare `schemaHash` after execution | Every time request is sent |

**Request change detection:**
- On opening a request with snapshots, compare current Postman definition vs saved snapshot's request
- If different: warning "El request cambio en Postman" with diff (added/removed params, URL change, etc.)
- Option: "Actualizar snapshot con nueva definicion"

**Response change detection:**
- After executing, compare new response `schemaHash` vs snapshot's
- If different: warning "La estructura de respuesta cambio" with field diff
- Option: "Actualizar snapshot" or "Guardar como nuevo"

### Schema Hash
- Parse response JSON body
- Extract structure: key names, types (`string`, `number`, `boolean`, `null`, `array`, `object`), nesting levels
- For arrays: use first element as template
- Hash function: djb2 (simple, deterministic, no dependencies) — lives in `shared/src/schemaHash.ts` so both client and server can use it
- Compare hashes for equality — different hash = structure changed

### Auto-Documentation
When a snapshot is saved, generate/update a markdown file:

**Location:** `.oficina/api-docs/{collection-name}/{folder-path}/{request-id}-{request-name}.md`
(Request ID in filename prevents collisions for same-named requests in different folders. Names sanitized: replace `/\:*?"<>|` with `-`.)

**Content:**
```markdown
# GET /api/users/:userId/transactions

## Endpoint
- **Method:** GET
- **URL:** https://api.example.com/api/users/:userId/transactions
- **Auth:** Bearer Token

## Parameters
| Name | Type | Location | Required | Example |
|------|------|----------|----------|---------|
| userId | path | URL | yes | "usr_abc123" |
| page | query | URL | no | "1" |

## Headers
| Header | Value |
|--------|-------|
| Authorization | Bearer {{token}} |

## Response (200 OK)
### Structure
- `data` (array)
  - `id` (string)
  - `amount` (number)
  - `currency` (string)
- `pagination` (object)
  - `page` (number)
  - `total` (number)
  - `hasNext` (boolean)

### Saved: "Respuesta exitosa usuarios MX"
> Version 3 — Updated 2026-03-22 15:42 by Backend Team

---
Auto-generated by Oficina Pixelart
```

**Purpose:** Agents read `.oficina/api-docs/` to understand available endpoints and their data contracts without executing requests.

### Storage

**Server as source of truth:**
- `apiSavedSnapshots: SavedSnapshot[]` in Zustand store but **NOT persisted** — fetched from server on mount (same pattern as `apiCollections`)
- Server writes to `.oficina/api-snapshots.json` inside the connected project directory
- `.oficina/` directory created automatically if it doesn't exist
- `.oficina/` should be added to project `.gitignore` (documented, not auto-added)
- Server endpoints (receive `projectPath` from query param, same as other project-scoped routes):
  - `GET /api/postman/snapshots?projectPath=...` — list all
  - `POST /api/postman/snapshots` — save new / update existing
  - `DELETE /api/postman/snapshots/:id` — delete
  - `GET /api/postman/snapshots/export` — download full JSON
  - `POST /api/postman/snapshots/import` — upload JSON, merge by requestId

**Import conflict resolution:**
- Match by `requestId` — if imported snapshot has same `requestId` as existing:
  - If imported `updatedAt` is newer → replace existing (show "Updated from import" notice)
  - If existing is newer → keep existing, skip import (show "Skipped: local is newer" notice)
  - User sees a summary after import: "3 added, 1 updated, 2 skipped"

**Sharing flow:**
1. Backend teammate saves snapshots in their oficina instance
2. Exports JSON file
3. Sends it to you (Slack, email, etc.)
4. You import it — snapshots match by `requestId` (same Postman enterprise account)
5. Timestamps visible to coordinate: "your snapshot is from March 22 3pm? mine too, we're good"

### Auto-doc generation
- Triggered on every snapshot save/update
- Server endpoint: `POST /api/postman/snapshots` also triggers doc generation
- Writes to `.oficina/api-docs/` inside the connected project
- Agents and chat can reference these docs for API context

### Files Changed
- `shared/src/types.ts` — add `SavedSnapshot` interface
- New: `shared/src/schemaHash.ts` — djb2 hash + JSON structure extraction (used by client and server)
- `client/src/store.ts` — add `apiSavedSnapshots` (in-memory, not persisted), actions, fetch on mount
- `client/src/components/ApiResponseViewer.tsx` — add "Guardar" button + save form
- `client/src/components/ApiRequestEditor.tsx` — add "Guardados" tab, load flow, change detection UI
- `client/src/components/ApiPanel.tsx` — fetch snapshots on mount alongside collections
- `server/src/postman-routes.ts` — snapshot CRUD + import/export endpoints
- New: `server/src/snapshot-docs.ts` — auto-documentation markdown generator
- `server/src/index.ts` — ensure `.oficina/` directory creation on project connect

---

## Implementation Order

1. **Feature 1** (sidebar names) — standalone, no dependencies
2. **Feature 2** (tabs) — restructures the store, must be done before snapshots
3. **Feature 3** (snapshots) — builds on top of the tab system

---

## Out of Scope
- Real-time sync between oficina instances (manual export/import is sufficient)
- Postman API for saving examples back to Postman (separate feature)
- WebSocket notifications when a teammate updates a snapshot
