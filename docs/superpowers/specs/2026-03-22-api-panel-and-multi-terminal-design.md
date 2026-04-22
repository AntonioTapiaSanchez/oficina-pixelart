# API Panel & Multi-Terminal Design

## Overview

Two new features for Oficina Pixelart:

1. **API Panel** — Postman-integrated HTTP client as a sidebar section. Browse collections/folders/requests, edit params/headers/body/auth, execute requests via server proxy, CRUD against Postman workspace. Full control by agents, chat, and manual use. Integrates as a workflow step.

2. **Multi-Terminal** — Real terminal with xterm.js + node-pty, multi-tab support. Agents/chat create dedicated terminals for long-running processes. Works identically via remote tunnel. Integrates as a workflow step.

Both features follow existing UI patterns (sidebar sections, pixelart + dark-minimal themes) and are controllable by agents, chat principal, and manual interaction.

---

## Feature 1: API Panel

### Architecture

New sidebar section `"api"` with two-pane layout:

- **Left pane:** Collection tree (collections > folders > requests) fetched from Postman MCP
- **Right pane:** Request editor (URL bar, method selector, tabs for Params/Headers/Body/Auth, Send button, response viewer)

### Data Flow

1. Client requests collections → Server calls Postman MCP → returns tree
2. User/Agent selects request → loads into editor
3. Edit params/headers/body → local React state
4. SEND → server receives request config → HTTP proxy (undici) → returns full response (status, headers, body, timing)
5. Save → server calls MCP `updateCollectionRequest` to persist to Postman
6. Create → MCP `createCollection`, `createCollectionFolder`, `createCollectionRequest`

### Server Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/postman/collections` | List workspace collections |
| GET | `/api/postman/collection/:id` | Full collection tree (folders + requests) |
| POST | `/api/postman/request/send` | HTTP proxy — execute request, return response |
| POST | `/api/postman/collections` | Create collection |
| PUT | `/api/postman/collections/:id` | Update collection |
| DELETE | `/api/postman/collections/:id` | Delete collection |
| POST | `/api/postman/folders` | Create folder in collection |
| PUT | `/api/postman/folders/:id` | Update folder |
| DELETE | `/api/postman/folders/:id` | Delete folder |
| POST | `/api/postman/requests` | Create request in collection/folder |
| PUT | `/api/postman/requests/:id` | Update request |
| DELETE | `/api/postman/requests/:id` | Delete request |
| GET | `/api/postman/environments` | List environments |
| GET | `/api/postman/environments/:id` | Get environment variables |
| POST | `/api/postman/environments/resolve` | Resolve `{{var}}` variables |

### Environment & Variables

- Import environments from Postman via MCP (`getEnvironments`, `getEnvironment`)
- Environment selector dropdown in the collection tree pane
- Variables resolve at send time: Postman env values as base, local overrides take precedence
- Local overrides stored in React state (not persisted — session only)

### Request Editor UI

```
┌──────────────────────────────────────────────┐
│ Collection Tree        │  Request Editor      │
│                        │                      │
│ 📁 Mi API             │ [GET ▾] [{{base_url}}/users  ] [SEND]
│   📁 Auth             │ ─────────────────────│
│     POST Login  ← sel │ Params│Headers│Body│Auth
│     POST Register     │ ─────────────────────│
│   📁 Users            │ key        │ value   │
│     GET /users        │ page       │ 1       │
│     GET /users/:id    │ limit      │ 20      │
│   📁 Products         │ ─────────────────────│
│                        │                      │
│ 📁 Otra Colección     │ Response    200 OK    │
│                        │ Time: 142ms Size: 2kb│
│ [+ Colección]          │ Body│Headers│Info    │
│ [+ Carpeta]            │ {                    │
│ [+ Request]            │   "users": [...]     │
│ [Env: staging ▾]       │ }                    │
└──────────────────────────────────────────────┘
```

- Method selector: GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD
- URL bar with variable highlighting (`{{var}}` shown in accent color)
- Tabs: Params (query string key-value), Headers (key-value), Body (raw/json/form-data/urlencoded), Auth (none/bearer/basic/apikey)
- Response viewer: status badge (color-coded), timing, size, tabs for Body (with syntax highlighting)/Headers/Info
- Context menu on tree items: rename, duplicate, move, delete

### CRUD Operations

- **Create collection:** button at bottom of tree, calls `createCollection` via MCP
- **Create folder:** right-click collection or "+" button, calls `createCollectionFolder` via MCP
- **Create request:** right-click folder/collection or "+" button, calls `createCollectionRequest` via MCP
- **Edit request:** changes auto-save to Postman on blur/send (debounced)
- **Delete:** confirmation dialog, calls respective MCP delete endpoint
- **Drag & drop:** reorder requests/folders within tree (calls `transferCollectionFolders`/`transferCollectionRequests` via MCP)

### HTTP Proxy Implementation

Server-side endpoint `/api/postman/request/send`:

```typescript
// Input
{
  method: "POST",
  url: "https://api.example.com/users",
  headers: { "Content-Type": "application/json", "Authorization": "Bearer xyz" },
  body: '{"name": "test"}',
  timeout: 30000
}

// Output
{
  status: 201,
  statusText: "Created",
  headers: { "content-type": "application/json", ... },
  body: '{"id": 1, "name": "test"}',
  duration: 142,
  size: 48
}
```

Uses Node's built-in global `fetch()` with `{ redirect: 'manual' }` to prevent auto-following redirects. Users see 301/302 responses and can choose to follow. No external dependency needed.

### Security

The HTTP proxy endpoint can make requests to any URL, which is an SSRF vector when Cloudflare tunnel is active.

Mitigations:
- Block requests to private/internal IP ranges by default (10.x, 172.16.x, 192.168.x, 127.x, ::1, 169.254.x)
- Allow override via `allowPrivateIPs: true` in request config (for local API testing)
- Log all proxy requests for audit

### Error Handling

- **Missing Postman API key:** API Panel shows setup prompt with link to configure
- **MCP server unreachable:** Show "Postman no disponible" banner, disable sync (can still use proxy to send requests)
- **Rate limit (60 req/min):** Queue requests with exponential backoff (1s, 2s, 4s). Show "Rate limit" badge in UI
- **Auto-save debounce:** 2 seconds. Rapid edits are coalesced into a single MCP update call

---

## Feature 2: Multi-Terminal

### Architecture

Replace current terminal (textarea + ansi-to-html) with xterm.js + node-pty.

- **Client:** `@xterm/xterm` + `@xterm/addon-fit` + `@xterm/addon-web-links`
- **Server:** `node-pty` for real PTY processes

### Multi-Tab Model

Each terminal tab is an independent PTY session:

```
┌─────────────────────────────────────────────────┐
│ [Terminal 1] [npm dev ●] [Agent: tests ●] [+]  │
├─────────────────────────────────────────────────┤
│ $ npm run dev                                   │
│ > oficina@0.5.2 dev                             │
│ > concurrently "npm run dev -w server" ...      │
│                                                 │
│ [server] listening on :4800                     │
│ [client] VITE v6.0.0 ready in 342ms            │
│                                                 │
│ $ █                                             │
└─────────────────────────────────────────────────┘
```

- Tab bar at top: name + status indicator (● running, ○ idle/exited)
- "+" button creates new terminal
- Close button (x) on each tab kills PTY and removes tab
- Tabs created by agents show agent name as label
- Tab names are editable (double-click to rename)

### Server Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/terminal/create` | Create new PTY, returns `{ terminalId, name }` |
| DELETE | `/api/terminal/:id` | Kill PTY, cleanup |
| GET | `/api/terminal/list` | List active terminals |
| POST | `/api/terminal/resize/:id` | Resize PTY `{ cols, rows }` |

### WebSocket Protocol

Bidirectional communication per terminal:

```
Client → Server:
  { type: "terminal:input", terminalId: "abc", data: "ls -la\r" }
  { type: "terminal:resize", terminalId: "abc", cols: 120, rows: 40 }

Server → Client:
  { type: "terminal:output", terminalId: "abc", data: "\x1b[32mfile.txt\x1b[0m\n" }
  { type: "terminal:exit", terminalId: "abc", code: 0 }
  { type: "terminal:created", terminalId: "abc", name: "Terminal 1", createdBy: "user" }
  { type: "terminal:closed", terminalId: "abc" }
```

### PTY Management (Server)

```typescript
// Map of active terminals
const terminals = new Map<string, { pty: IPty; name: string; createdBy: string }>();

// Create: spawn PTY with user's default shell
const pty = spawn(shell, [], {
  name: "xterm-256color",
  cols: 120,
  rows: 40,
  cwd: projectPath,
  env: { ...process.env, ...shellEnv }
});

// Data flow: PTY stdout → broadcast to all WS clients
pty.onData((data) => broadcast({ type: "terminal:output", terminalId, data }));

// Input from client → PTY stdin
pty.write(inputData);
```

### Performance & Reconnection

- **Output batching:** Buffer PTY output into ~50ms windows before broadcasting via WebSocket. Reduces chattiness over Cloudflare tunnel.
- **Scrollback buffer:** Maintain a circular buffer of last 10,000 bytes per terminal. When a client reconnects (page reload, remote reconnect), replay the buffer so the terminal is not empty.

### xterm.js Theming

Map oficina themes to xterm.js `ITheme`:

- **pixelart:** warm tones — background `#2a1f1a`, foreground `#e8d5b0`, cursor `#c4956a`, selection `rgba(196,149,106,0.3)`, ANSI colors matching RPG palette
- **dark-minimal:** cool tones — background `var(--color-bg-primary)`, foreground `var(--color-text-primary)`, cursor `var(--color-accent)`, standard ANSI colors

### Migration from Current Terminal

- Remove `TerminalPanel.tsx` (textarea-based)
- Remove `terminal-routes.ts` (`/api/terminal/exec`, `/api/terminal/kill`)
- Remove store fields: `terminalOutput`, `terminalRunning`, `terminalHistory`
- Add new store fields: `terminals: Record<string, TerminalTab>`, `activeTerminalId: string | null`
- Keep `/api/terminal/exec` as a **non-interactive endpoint** for agents that just need command output without a full terminal (backward compat)

### Dependencies

**Server:**
- `node-pty` — native PTY binding

**Client:**
- `@xterm/xterm` — terminal emulator
- `@xterm/addon-fit` — auto-resize to container
- `@xterm/addon-web-links` — clickable URLs in terminal

**`node-pty` build strategy:**

- **Development:** `npm install` compiles for the host platform automatically
- **Tauri production builds:** Use `@homebridge/node-pty-prebuilt-multiarch` instead of `node-pty` — provides prebuilt binaries for all targets (macOS arm64/x64, Linux x64, Windows x64), avoiding build-time compilation in CI
- **Fallback:** If `node-pty` fails to load at runtime (e.g., missing binary), gracefully degrade to the legacy `/api/terminal/exec` endpoint and show a warning: "Terminal interactiva no disponible, usando modo básico"
- **Sidecar bundling:** The prebuilt `.node` binary must be included in `src-tauri/tauri.conf.json` resources alongside `server.mjs` and `node_modules`

---

## Feature 3: Agent & Workflow Integration

### Agent/Chat Actions

Both features expose actions invocable by agents and chat principal:

**API Panel actions:**
- `api:send-request` — execute an existing request by collection/folder/name path
- `api:create-request` — create new request in a collection/folder
- `api:update-request` — modify an existing request

**Terminal actions:**
- `terminal:run` — execute a command, return output inline (no tab created)
- `terminal:open` — create dedicated terminal tab for long-running process
- `terminal:write` — send input to an existing terminal
- `terminal:close` — close a terminal tab

### Dual-Destination Results

When an agent executes an API request or opens a terminal:

1. **Panel opens** showing the action (request editor with response, or terminal with output)
2. **Result reported back** to the agent's chat as context (status/body for API, exit code/output for terminal)
3. Agent can **chain actions** based on the result

### Workflow Steps

Two new step types for the workflow editor. The existing `StepDef` interface in `shared/src/workflow-types.ts` will be extended with:

```typescript
// Add to StepDef interface
type?: 'agent' | 'action' | 'http-request' | 'terminal';
config?: {
  // http-request: collection, folder, request, method, url, headers, body
  // terminal: command, waitForExit, timeout
  [key: string]: unknown;
};
expect?: {
  status?: number;       // for http-request
  exitCode?: number;     // for terminal
  [key: string]: unknown;
};
output?: string;         // variable name to store result
```

Backward compatibility: existing workflows without `type` field continue working — they infer type from `agent`/`action`/`command` fields as before.

```yaml
# HTTP Request step
- id: check-health
  type: http-request
  config:
    collection: "My API"
    folder: "Health"
    request: "GET /health"
    # Or inline request:
    method: GET
    url: "{{base_url}}/health"
    headers:
      Authorization: "Bearer {{token}}"
  expect:
    status: 200
  output: healthResponse

# Terminal step
- id: run-migrations
  type: terminal
  config:
    command: "npm run migrate"
    waitForExit: true
    timeout: 60000
  expect:
    exitCode: 0
  output: migrationResult
```

### WebSocket Events for Coordination

```
api:request-started    → { requestId, agentId?, url, method }
api:request-completed  → { requestId, agentId?, status, duration, bodyPreview }
terminal:created       → { terminalId, name, createdBy }
terminal:closed        → { terminalId }
```

All clients (local + remote) receive these events for real-time visibility.

### WSEvent Type Updates

New variants added to the `WSEvent` union in `shared/src/types.ts`:

```typescript
| { type: "terminal:output"; terminalId: string; data: string }
| { type: "terminal:exit"; terminalId: string; code: number }
| { type: "terminal:created"; terminalId: string; name: string; createdBy: string }
| { type: "terminal:closed"; terminalId: string }
| { type: "terminal:input"; terminalId: string; data: string }
| { type: "terminal:resize"; terminalId: string; cols: number; rows: number }
| { type: "api:request-started"; requestId: string; agentId?: string; url: string; method: string }
| { type: "api:request-completed"; requestId: string; agentId?: string; status: number; duration: number; bodyPreview: string }
```

The old `terminal:output` shape (with `line`/`lineType`) is replaced. The legacy `/api/terminal/exec` endpoint is kept but adapted to emit the new `terminal:output` shape (with `terminalId: "exec"` as a virtual terminal).

### Agent Action: `terminal:run`

`terminal:run` is an alias that internally calls `/api/terminal/exec`. It exists as a named action so agents and workflows can reference it consistently. Same semantics: execute command, return stdout/stderr, no PTY created.

### `createdBy` Values

The `createdBy` field on terminal tabs accepts: `"user"` (manual), agent process ID (e.g., `"agent-abc123"`), `"chat"` (from main chat), or `"workflow:<executionId>"` (from workflow step).

---

## File Structure

### New Files

```
server/src/
  postman-routes.ts        # API Panel endpoints (CRUD + proxy)
  postman-proxy.ts         # HTTP proxy implementation (undici)
  postman-env.ts           # Environment variable resolution
  pty-manager.ts           # PTY lifecycle management (node-pty)
  pty-routes.ts            # Terminal endpoints (create/destroy/resize/list)

client/src/components/
  ApiPanel.tsx             # Main API panel (sidebar section)
  ApiCollectionTree.tsx    # Left pane — collection/folder/request tree
  ApiRequestEditor.tsx     # Right pane — URL bar, tabs, send button
  ApiResponseViewer.tsx    # Response display (status, body, headers)
  ApiEnvironmentSelector.tsx # Environment dropdown + override editor
  XTerminal.tsx            # xterm.js terminal component
  TerminalTabs.tsx         # Multi-tab terminal container (replaces TerminalPanel.tsx)
```

### Modified Files

```
server/src/routes.ts       # Register new routes
server/src/ws.ts           # Handle new WS events (terminal:input/resize, api events)
client/src/store.ts        # New state for API panel + terminals
client/src/ws-client.ts    # Handle new WS events
client/src/components/Sidebar.tsx    # Add "api" section
client/src/components/MainPanel.tsx  # Render ApiPanel and TerminalTabs
shared/src/types.ts        # New types for API requests, terminal tabs
```

### Removed Files

```
client/src/components/TerminalPanel.tsx  # Replaced by TerminalTabs + XTerminal
server/src/terminal-routes.ts           # Replaced by pty-routes.ts (keep /exec for compat)
```

---

## Sidebar Integration

The "api" section is added to the sidebar between "build" and "terminal":

| Position | Section | Shortcut | Pixelart Icon | Dark-minimal Icon |
|----------|---------|----------|---------------|-------------------|
| 1 | proyecto | Ctrl+1 | backpack sprite | `📦` |
| 2 | git | Ctrl+2 | key sprite | `🔑` |
| 3 | monitor | Ctrl+3 | compass sprite | `🧭` |
| 4 | workflows | Ctrl+4 | wrench sprite | `🔧` |
| 5 | build | Ctrl+5 | hammer sprite | `🔨` |
| 6 | **api** | **Ctrl+6** | **potion sprite** | **`⚡`** |
| 7 | terminal | Ctrl+` | scroll sprite | `📜` |

The `SidebarSection` type updates to: `'proyecto' | 'git' | 'monitor' | 'workflows' | 'build' | 'api' | 'terminal'`

---

## UI Themes

Both features follow existing theme patterns:

- **pixelart theme:** `rpg-btn-beige`, `rpg-btn-grey`, inset brown/beige styles, pixelart borders
- **dark-minimal theme:** `dm-btn`, CSS variable-based colors, clean borders
- Use `panelStyle(theme)`, `insetStyle(theme)` from `themeStyles.ts`
- Tree view icons: pixelart sprites for pixelart theme, unicode for dark-minimal
- Method badges color-coded: GET=green, POST=blue, PUT=orange, PATCH=yellow, DELETE=red

---

## Constraints & Notes

- `node-pty` is a native module — requires build tools on each platform (already handled by Tauri build matrix)
- Postman API rate limits: 60 requests/minute for free tier. Collection tree should be fetched once and updated on demand, not polled.
- HTTP proxy must not follow redirects by default (user should see 301/302 responses). Configurable via option.
- Terminal PTY processes must be cleaned up on server shutdown (graceful SIGTERM to all PTYs)
- Max terminals: 10 per project (prevent resource exhaustion)
- Max response body display: 1MB. Larger responses show truncated preview with download option.
