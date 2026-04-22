# Agent Office MVP — Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local web app that visualizes Claude Code agents as animated pixel-art characters in a 2D office, connected to any project via filesystem scanning and WebSocket events.

**Architecture:** Monorepo with three packages — `shared` (types), `server` (Express + WS + Chokidar), `client` (Vite + React + Pixi.js). The server scans a project directory for agents and watches for state changes. The client renders a pixel-art office with animated sprites managed by Pixi.js and UI chrome managed by React.

**Tech Stack:** TypeScript, Vite, React 18, Pixi.js 8, Zustand, Express, ws, Chokidar, Vitest

**Spec:** `docs/superpowers/specs/2026-03-17-agent-office-design.md` (in fiado-user-wallet-app)

---

## File Structure

```
oficina-pixelart/
  package.json                    # Root workspace config + scripts
  tsconfig.base.json              # Shared TS config
  .gitignore

  shared/
    package.json
    tsconfig.json
    src/
      types.ts                    # AgentState, AgentMeta, Progress, StatusFile, WSEvent, HookEvent
      personalities.ts            # Built-in personality map for known agents
      constants.ts                # Ports, paths, limits

  server/
    package.json
    tsconfig.json
    src/
      index.ts                    # Entry: Express + WS setup, bind to 127.0.0.1:4800
      scanner.ts                  # Scan project dir for .claude/agents/*.md and status files
      watcher.ts                  # Chokidar file watcher for status changes
      routes.ts                   # Express routes: /api/connect, /api/agents, /api/status, /api/hooks
      ws.ts                       # WebSocket broadcast manager
      state.ts                    # In-memory state: connected project, agent roster, watchers
    tests/
      scanner.test.ts
      routes.test.ts

  client/
    package.json
    tsconfig.json
    index.html
    vite.config.ts
    src/
      main.tsx                    # React entry
      App.tsx                     # Layout: Toolbar + Canvas + SidePanel + StatusBar
      store.ts                    # Zustand store: OfficeStore
      ws-client.ts                # WebSocket client with auto-reconnect
      components/
        Toolbar.tsx               # Project name + settings
        ConnectDialog.tsx         # Modal to input project path
        SidePanel.tsx             # Selected agent details
        StatusBar.tsx             # Summary counts
      pixi/
        OfficeScene.tsx           # Main Pixi.js canvas component
        OfficeBackground.ts       # Tilemap/background renderer
        AgentSprite.ts            # AnimatedSprite wrapper per agent
        SpriteManager.ts          # Load spritesheets, manage animations
        positions.ts              # Cubicle/break-room coordinates
      styles/
        global.css                # Dark theme, retro font

  assets/
    sprites/
      placeholder.png            # 128x160 colored rectangle placeholder per state
    office/
      background.png             # Pixel-art office background (placeholder)
    fonts/
      PressStart2P.woff2         # Retro pixel font
```

---

### Task 1: Project Scaffolding

**Files:**
- Create: `package.json`, `tsconfig.base.json`, `.gitignore`
- Create: `shared/package.json`, `shared/tsconfig.json`
- Create: `server/package.json`, `server/tsconfig.json`
- Create: `client/package.json`, `client/tsconfig.json`, `client/vite.config.ts`, `client/index.html`

- [ ] **Step 1: Init git repo and root package.json with npm workspaces**

```bash
cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart
git init
```

```json
// package.json
{
  "name": "oficina-pixelart",
  "private": true,
  "workspaces": ["shared", "server", "client"],
  "scripts": {
    "dev": "concurrently \"npm run dev -w server\" \"npm run dev -w client\"",
    "build": "npm run build -w shared && npm run build -w server && npm run build -w client"
  },
  "devDependencies": {
    "concurrently": "^9.1.0",
    "typescript": "^5.7.0"
  }
}
```

- [ ] **Step 2: Create tsconfig.base.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "esModuleInterop": true,
    "strict": true,
    "skipLibCheck": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "outDir": "dist"
  }
}
```

- [ ] **Step 3: Create .gitignore**

```
node_modules/
dist/
.env
*.tsbuildinfo
```

- [ ] **Step 4: Create shared package**

```json
// shared/package.json
{
  "name": "@oficina/shared",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch"
  }
}
```

```json
// shared/tsconfig.json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src"]
}
```

- [ ] **Step 5: Create server package**

```json
// server/package.json
{
  "name": "@oficina/server",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "test": "vitest run"
  },
  "dependencies": {
    "@oficina/shared": "*",
    "express": "^5.1.0",
    "ws": "^8.18.0",
    "chokidar": "^4.0.0",
    "gray-matter": "^4.0.3"
  },
  "devDependencies": {
    "@types/express": "^5.0.0",
    "@types/ws": "^8.5.0",
    "supertest": "^7.0.0",
    "@types/supertest": "^6.0.0",
    "tsx": "^4.19.0",
    "vitest": "^3.0.0"
  }
}
```

```json
// server/tsconfig.json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "src",
    "outDir": "dist"
  },
  "include": ["src", "tests"]
}
```

```ts
// server/vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
  },
});
```
```

- [ ] **Step 6: Create client package**

```json
// client/package.json
{
  "name": "@oficina/client",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  },
  "dependencies": {
    "@oficina/shared": "*",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "pixi.js": "^8.6.0",
    "zustand": "^5.0.0"
  },
  "devDependencies": {
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "^4.4.0",
    "vite": "^6.0.0"
  }
}
```

```ts
// client/vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
});
```

```json
// client/tsconfig.json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "noEmit": true
  },
  "include": ["src"]
}
```

```html
<!-- client/index.html -->
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Oficina Pixelart</title>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/src/main.tsx"></script>
</body>
</html>
```

- [ ] **Step 7: Install dependencies**

```bash
cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart
npm install
```

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "chore: scaffold monorepo with shared, server, and client workspaces"
```

---

### Task 2: Shared Types & Personalities

**Files:**
- Create: `shared/src/types.ts`
- Create: `shared/src/personalities.ts`
- Create: `shared/src/constants.ts`
- Create: `shared/src/index.ts`

- [ ] **Step 1: Create shared types**

```ts
// shared/src/types.ts
export type AgentState = "idle" | "walking" | "working" | "done" | "failed";

export const STATE_TO_SPRITE: Record<AgentState, string> = {
  idle: "idle",
  walking: "walk",
  working: "work",
  done: "celebrate",
  failed: "fail",
};

export interface AgentMeta {
  id: string;
  name: string;
  role: string;
  spriteKey: string;
  personality: string;
}

export interface Progress {
  current: number;
  total: number;
  label: string;
}

export interface StatusFile {
  agentId: string;
  state: AgentState;
  startedAt?: string;
  completedAt?: string;
  progress?: Progress;
  error?: string;
  outputFiles?: string[];
}

export interface HookEvent {
  event: "agent:start" | "agent:progress" | "agent:complete" | "agent:error";
  agentId: string;
  projectPath: string;
  payload: Record<string, unknown>;
}

export type WSEvent =
  | { type: "agent:state-change"; agentId: string; state: AgentState }
  | { type: "agent:progress"; agentId: string; progress: Progress }
  | { type: "agent:discovered"; agent: AgentMeta }
  | { type: "project:connected"; projectName: string; agents: AgentMeta[] };

export interface Agent {
  id: string;
  name: string;
  personality: string;
  role: string;
  state: AgentState;
  progress?: Progress;
  spriteKey: string;
}
```

- [ ] **Step 2: Create personalities map**

```ts
// shared/src/personalities.ts
import type { AgentMeta } from "./types.js";

export const KNOWN_AGENTS: Record<string, Omit<AgentMeta, "id" | "role">> = {
  "flow-analyzer": {
    name: "El Detective",
    spriteKey: "flow-analyzer",
    personality: "Curioso, siempre investigando, obsesivo con los detalles",
  },
  "flow-docs": {
    name: "El Profesor",
    spriteKey: "flow-docs",
    personality: "Amable, siempre leyendo, le gusta explicar cosas",
  },
  "fiado-creation-agent": {
    name: "El Constructor",
    spriteKey: "fiado-creation-agent",
    personality: "Energetico, optimista, siempre quiere construir algo",
  },
  "fiado-refactoring-agent": {
    name: "El Mecanico",
    spriteKey: "fiado-refactoring-agent",
    personality: "Calmado, meticuloso, le molesta el codigo desordenado",
  },
  "test-generator": {
    name: "El Cientifico",
    spriteKey: "test-generator",
    personality: "Nerd, meticuloso, le emociona crear tests nuevos",
  },
  "test-runner": {
    name: "El Corredor",
    spriteKey: "test-runner",
    personality: "Hiperactivo, impaciente, siempre listo para correr",
  },
  "test-debugger": {
    name: "El Detective Oscuro",
    spriteKey: "test-debugger",
    personality: "Paranoico, sospecha de todo, ve bugs en todos lados",
  },
  "sentry-error-analyst": {
    name: "El Robot",
    spriteKey: "sentry-error-analyst",
    personality: "Logico, preciso, habla como robot pero intenta ser humano",
  },
};

export function resolvePersonality(agentId: string): Omit<AgentMeta, "id" | "role"> {
  if (KNOWN_AGENTS[agentId]) return KNOWN_AGENTS[agentId];
  return {
    name: agentId,
    spriteKey: "generic",
    personality: "Nuevo empleado, aun por conocer",
  };
}
```

- [ ] **Step 3: Create constants**

```ts
// shared/src/constants.ts
export const SERVER_PORT = 4800;
export const SERVER_HOST = "127.0.0.1";
export const WS_PATH = "/ws";
export const MAX_VISIBLE_CUBICLES = 10;
export const SPRITE_SIZE = 32;
export const SPRITE_COLS = 4;
export const SPRITE_ROWS = 5;
```

- [ ] **Step 4: Create barrel export**

```ts
// shared/src/index.ts
export * from "./types.js";
export * from "./personalities.js";
export * from "./constants.js";
```

- [ ] **Step 5: Build shared and commit**

```bash
cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart
npm run build -w shared
git add -A
git commit -m "feat: add shared types, personality map, and constants"
```

---

### Task 3: Server — Project Scanner

**Files:**
- Create: `server/src/scanner.ts`
- Create: `server/tests/scanner.test.ts`

- [ ] **Step 1: Write failing test for scanner**

```ts
// server/tests/scanner.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, writeFileSync, rmSync } from "fs";
import { join } from "path";
import { scanProject } from "../src/scanner.js";

const TMP = join(import.meta.dirname, "__tmp_scan__");

beforeEach(() => {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(join(TMP, ".claude", "agents"), { recursive: true });
});

afterEach(() => {
  rmSync(TMP, { recursive: true, force: true });
});

describe("scanProject", () => {
  it("discovers agents from .claude/agents/*.md", async () => {
    writeFileSync(
      join(TMP, ".claude", "agents", "test-generator.md"),
      "---\ndescription: Generates tests\n---\nContent here"
    );
    const agents = await scanProject(TMP);
    expect(agents).toHaveLength(1);
    expect(agents[0].id).toBe("test-generator");
    expect(agents[0].name).toBe("El Cientifico");
    expect(agents[0].role).toBe("Generates tests");
  });

  it("returns empty array for project with no agents dir", async () => {
    rmSync(join(TMP, ".claude"), { recursive: true, force: true });
    const agents = await scanProject(TMP);
    expect(agents).toEqual([]);
  });

  it("assigns generic personality to unknown agents", async () => {
    writeFileSync(
      join(TMP, ".claude", "agents", "custom-agent.md"),
      "---\ndescription: Does custom stuff\n---\n"
    );
    const agents = await scanProject(TMP);
    expect(agents[0].spriteKey).toBe("generic");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart
npm test -w server
```
Expected: FAIL — `scanProject` not found.

- [ ] **Step 3: Implement scanner**

```ts
// server/src/scanner.ts
import { readdir, readFile, access } from "fs/promises";
import { join, basename } from "path";
import matter from "gray-matter";
import { resolvePersonality } from "@oficina/shared";
import type { AgentMeta } from "@oficina/shared";

export async function scanProject(projectPath: string): Promise<AgentMeta[]> {
  const agentsDir = join(projectPath, ".claude", "agents");

  try {
    await access(agentsDir);
  } catch {
    return [];
  }

  const files = await readdir(agentsDir);
  const mdFiles = files.filter((f) => f.endsWith(".md"));

  const agents: AgentMeta[] = [];

  for (const file of mdFiles) {
    const content = await readFile(join(agentsDir, file), "utf-8");
    const { data } = matter(content);
    const id = basename(file, ".md");
    const personality = resolvePersonality(id);

    agents.push({
      id,
      ...personality,
      role: (data.description as string) || "Sin descripcion",
    });
  }

  return agents;
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npm test -w server
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add project scanner with agent discovery from .claude/agents"
```

---

### Task 4: Server — State Manager & WebSocket Broadcaster

**Files:**
- Create: `server/src/state.ts`
- Create: `server/src/ws.ts`

- [ ] **Step 1: Implement state manager**

```ts
// server/src/state.ts
import type { Agent, AgentMeta, AgentState, Progress } from "@oficina/shared";
import type { FSWatcher } from "chokidar";

interface ProjectState {
  path: string;
  name: string;
  agents: Map<string, Agent>;
  watcher: FSWatcher | null;
}

let current: ProjectState | null = null;

export function getState(): ProjectState | null {
  return current;
}

export function setState(state: ProjectState): void {
  current = state;
}

export function clearState(): void {
  if (current?.watcher) {
    current.watcher.close();
  }
  current = null;
}

export function updateAgentState(agentId: string, state: AgentState): boolean {
  if (!current) return false;
  const agent = current.agents.get(agentId);
  if (!agent) return false;
  agent.state = state;
  return true;
}

export function updateAgentProgress(agentId: string, progress: Progress): boolean {
  if (!current) return false;
  const agent = current.agents.get(agentId);
  if (!agent) return false;
  agent.progress = progress;
  return true;
}

export function agentsFromMeta(metas: AgentMeta[]): Map<string, Agent> {
  const map = new Map<string, Agent>();
  for (const meta of metas) {
    map.set(meta.id, {
      ...meta,
      state: "idle",
      progress: undefined,
    });
  }
  return map;
}
```

- [ ] **Step 2: Implement WebSocket broadcaster**

```ts
// server/src/ws.ts
import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import type { WSEvent } from "@oficina/shared";

let wss: WebSocketServer;

export function setupWebSocket(server: Server): void {
  wss = new WebSocketServer({ server, path: "/ws" });
}

export function broadcast(event: WSEvent): void {
  if (!wss) return;
  const data = JSON.stringify(event);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: add server state manager and WebSocket broadcaster"
```

---

### Task 5: Server — File Watcher

**Files:**
- Create: `server/src/watcher.ts`

- [ ] **Step 1: Implement watcher**

```ts
// server/src/watcher.ts
import chokidar from "chokidar";
import { readFile } from "fs/promises";
import { join } from "path";
import type { StatusFile } from "@oficina/shared";
import { getState, updateAgentState, updateAgentProgress } from "./state.js";
import { broadcast } from "./ws.js";

export function startWatcher(projectPath: string): chokidar.FSWatcher {
  const patterns = [
    join(projectPath, "**/.agent-status/*.status.json"),
    join(projectPath, "**/*.status.json"),
  ];

  const watcher = chokidar.watch(patterns, {
    ignoreInitial: true,
    ignored: /node_modules/,
  });

  watcher.on("change", handleStatusChange);
  watcher.on("add", handleStatusChange);

  return watcher;
}

async function handleStatusChange(filePath: string): Promise<void> {
  try {
    const content = await readFile(filePath, "utf-8");
    const status: StatusFile = JSON.parse(content);

    const updated = updateAgentState(status.agentId, status.state);
    if (updated) {
      broadcast({ type: "agent:state-change", agentId: status.agentId, state: status.state });
    }

    if (status.progress) {
      updateAgentProgress(status.agentId, status.progress);
      broadcast({ type: "agent:progress", agentId: status.agentId, progress: status.progress });
    }
  } catch {
    // Ignore malformed status files
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add -A
git commit -m "feat: add chokidar file watcher for agent status changes"
```

---

### Task 6: Server — Express Routes

**Files:**
- Create: `server/src/routes.ts`
- Create: `server/tests/routes.test.ts`

- [ ] **Step 1: Write failing test for routes**

```ts
// server/tests/routes.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, writeFileSync, rmSync } from "fs";
import { join } from "path";
import express from "express";
import request from "supertest";
import { createRoutes } from "../src/routes.js";
import { clearState } from "../src/state.js";

const TMP = join(import.meta.dirname, "__tmp_routes__");

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(createRoutes());
  return app;
}

beforeEach(() => {
  clearState();
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(join(TMP, ".claude", "agents"), { recursive: true });
  writeFileSync(
    join(TMP, ".claude", "agents", "test-runner.md"),
    "---\ndescription: Runs tests\n---\n"
  );
});

afterEach(() => {
  clearState();
  rmSync(TMP, { recursive: true, force: true });
});

describe("POST /api/connect", () => {
  it("connects to a valid project and returns agents", async () => {
    const res = await request(buildApp())
      .post("/api/connect")
      .send({ path: TMP })
      .expect(200);
    expect(res.body.projectName).toBeDefined();
    expect(res.body.agents).toHaveLength(1);
    expect(res.body.agents[0].id).toBe("test-runner");
  });

  it("returns 400 for non-existent path", async () => {
    await request(buildApp())
      .post("/api/connect")
      .send({ path: "/nonexistent/path" })
      .expect(400);
  });

  it("returns empty agents for project with no agents dir", async () => {
    rmSync(join(TMP, ".claude"), { recursive: true, force: true });
    const res = await request(buildApp())
      .post("/api/connect")
      .send({ path: TMP })
      .expect(200);
    expect(res.body.agents).toEqual([]);
  });
});
```

- [ ] **Step 2: Implement routes**

```ts
// server/src/routes.ts
import { Router } from "express";
import { access } from "fs/promises";
import { basename } from "path";
import { scanProject } from "./scanner.js";
import { getState, setState, clearState, agentsFromMeta } from "./state.js";
import { startWatcher } from "./watcher.js";
import { broadcast } from "./ws.js";

export function createRoutes(): Router {
  const router = Router();

  router.post("/api/connect", async (req, res) => {
    const { path: projectPath } = req.body;

    if (!projectPath || typeof projectPath !== "string") {
      return res.status(400).json({ error: "path_required" });
    }

    try {
      await access(projectPath);
    } catch {
      return res.status(400).json({ error: "path_not_found" });
    }

    // Clean up previous connection
    clearState();

    const metas = await scanProject(projectPath);
    const agents = agentsFromMeta(metas);
    const watcher = startWatcher(projectPath);
    const name = basename(projectPath);

    setState({ path: projectPath, name, agents, watcher });

    broadcast({ type: "project:connected", projectName: name, agents: metas });

    res.json({ projectName: name, agents: metas });
  });

  router.get("/api/agents", (_req, res) => {
    const state = getState();
    if (!state) return res.json({ agents: [] });
    res.json({ agents: Array.from(state.agents.values()) });
  });

  router.get("/api/status", (_req, res) => {
    const state = getState();
    if (!state) return res.json({ connected: false });
    res.json({
      connected: true,
      projectName: state.name,
      projectPath: state.path,
      agents: Array.from(state.agents.values()),
    });
  });

  router.post("/api/hooks/agent-event", (req, res) => {
    const { event, agentId, payload } = req.body;
    const state = getState();

    if (!state || !agentId) {
      return res.status(400).json({ error: "invalid_event" });
    }

    const stateMap: Record<string, string> = {
      "agent:start": "working",
      "agent:complete": "done",
      "agent:error": "failed",
    };

    if (stateMap[event]) {
      const agent = state.agents.get(agentId);
      if (agent) {
        agent.state = stateMap[event] as any;
        broadcast({ type: "agent:state-change", agentId, state: agent.state });
      }
    }

    if (event === "agent:progress" && payload?.progress) {
      const agent = state.agents.get(agentId);
      if (agent) {
        agent.progress = payload.progress as any;
        broadcast({ type: "agent:progress", agentId, progress: agent.progress! });
      }
    }

    res.json({ ok: true });
  });

  return router;
}
```

- [ ] **Step 3: Run tests**

```bash
npm test -w server
```

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: add Express routes for connect, agents, status, and hooks"
```

---

### Task 7: Server — Entry Point

**Files:**
- Create: `server/src/index.ts`

- [ ] **Step 1: Create server entry**

```ts
// server/src/index.ts
import express from "express";
import { createServer } from "http";
import { SERVER_HOST, SERVER_PORT } from "@oficina/shared";
import { createRoutes } from "./routes.js";
import { setupWebSocket } from "./ws.js";

const app = express();

// CORS for local dev (client on 5173, server on 4800)
app.use((_req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "http://127.0.0.1:5173");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (_req.method === "OPTIONS") { res.sendStatus(204); return; }
  next();
});

app.use(express.json());
app.use(createRoutes());

const server = createServer(app);
setupWebSocket(server);

server.listen(SERVER_PORT, SERVER_HOST, () => {
  console.log(`[oficina] Server running at http://${SERVER_HOST}:${SERVER_PORT}`);
  console.log(`[oficina] WebSocket at ws://${SERVER_HOST}:${SERVER_PORT}/ws`);
});
```

- [ ] **Step 2: Verify server starts**

```bash
cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart
npm run dev -w server
# Expected: "[oficina] Server running at http://127.0.0.1:4800"
# Ctrl+C to stop
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: add server entry point with Express + WebSocket"
```

---

### Task 8: Client — Zustand Store & WebSocket Client

**Files:**
- Create: `client/src/store.ts`
- Create: `client/src/ws-client.ts`

- [ ] **Step 1: Create Zustand store**

```ts
// client/src/store.ts
import { create } from "zustand";
import type { Agent, AgentState, Progress, AgentMeta } from "@oficina/shared";

interface OfficeStore {
  projectPath: string | null;
  projectName: string | null;
  agents: Map<string, Agent>;
  selectedAgentId: string | null;

  setProject: (name: string, path: string, agents: AgentMeta[]) => void;
  updateAgentState: (agentId: string, state: AgentState) => void;
  updateAgentProgress: (agentId: string, progress: Progress) => void;
  addAgent: (agent: AgentMeta) => void;
  selectAgent: (id: string | null) => void;
}

export const useOfficeStore = create<OfficeStore>((set) => ({
  projectPath: null,
  projectName: null,
  agents: new Map(),
  selectedAgentId: null,

  setProject: (name, path, metas) =>
    set({
      projectName: name,
      projectPath: path,
      agents: new Map(
        metas.map((m) => [m.id, { ...m, state: "idle" as const, progress: undefined }])
      ),
    }),

  updateAgentState: (agentId, state) =>
    set((s) => {
      const agents = new Map(s.agents);
      const agent = agents.get(agentId);
      if (agent) agents.set(agentId, { ...agent, state });
      return { agents };
    }),

  updateAgentProgress: (agentId, progress) =>
    set((s) => {
      const agents = new Map(s.agents);
      const agent = agents.get(agentId);
      if (agent) agents.set(agentId, { ...agent, progress });
      return { agents };
    }),

  addAgent: (meta) =>
    set((s) => {
      const agents = new Map(s.agents);
      agents.set(meta.id, { ...meta, state: "idle", progress: undefined });
      return { agents };
    }),

  selectAgent: (id) => set({ selectedAgentId: id }),
}));
```

- [ ] **Step 2: Create WebSocket client with auto-reconnect**

```ts
// client/src/ws-client.ts
import type { WSEvent } from "@oficina/shared";
import { SERVER_HOST, SERVER_PORT } from "@oficina/shared";
import { useOfficeStore } from "./store.js";

let ws: WebSocket | null = null;
let reconnectDelay = 1000;
const MAX_DELAY = 30000;

export function connectWS(): void {
  ws = new WebSocket(`ws://${SERVER_HOST}:${SERVER_PORT}/ws`);

  ws.onopen = () => {
    console.log("[ws] connected");
    reconnectDelay = 1000;
  };

  ws.onmessage = (event) => {
    const data: WSEvent = JSON.parse(event.data);
    const store = useOfficeStore.getState();

    switch (data.type) {
      case "project:connected":
        // Already handled via HTTP response
        break;
      case "agent:state-change":
        store.updateAgentState(data.agentId, data.state);
        break;
      case "agent:progress":
        store.updateAgentProgress(data.agentId, data.progress);
        break;
      case "agent:discovered":
        store.addAgent(data.agent);
        break;
    }
  };

  ws.onclose = () => {
    console.log(`[ws] disconnected, reconnecting in ${reconnectDelay}ms`);
    setTimeout(() => {
      reconnectDelay = Math.min(reconnectDelay * 2, MAX_DELAY);
      connectWS();
    }, reconnectDelay);
  };
}
```

- [ ] **Step 3: Commit**

```bash
git add -A
git commit -m "feat: add Zustand store and WebSocket client with auto-reconnect"
```

---

### Task 9: Client — React Shell (App, Toolbar, ConnectDialog, StatusBar)

**Files:**
- Create: `client/src/main.tsx`
- Create: `client/src/App.tsx`
- Create: `client/src/components/Toolbar.tsx`
- Create: `client/src/components/ConnectDialog.tsx`
- Create: `client/src/components/SidePanel.tsx`
- Create: `client/src/components/StatusBar.tsx`
- Create: `client/src/styles/global.css`

- [ ] **Step 1: Create global CSS (dark retro theme)**

```css
/* client/src/styles/global.css */
@import url('https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap');

* { margin: 0; padding: 0; box-sizing: border-box; }

body {
  background: #1a1a2e;
  color: #e0e0e0;
  font-family: 'Press Start 2P', monospace;
  font-size: 10px;
  overflow: hidden;
}

#root {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
}
```

- [ ] **Step 2: Create main.tsx entry**

```tsx
// client/src/main.tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { connectWS } from "./ws-client.js";
import "./styles/global.css";

connectWS();
createRoot(document.getElementById("root")!).render(
  <StrictMode><App /></StrictMode>
);
```

- [ ] **Step 3: Create App layout**

```tsx
// client/src/App.tsx
import { useOfficeStore } from "./store.js";
import { Toolbar } from "./components/Toolbar.js";
import { ConnectDialog } from "./components/ConnectDialog.js";
import { SidePanel } from "./components/SidePanel.js";
import { StatusBar } from "./components/StatusBar.js";

export function App() {
  const projectName = useOfficeStore((s) => s.projectName);

  if (!projectName) return <ConnectDialog />;

  return (
    <>
      <Toolbar />
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        <div id="pixi-container" style={{ flex: 1 }} />
        <SidePanel />
      </div>
      <StatusBar />
    </>
  );
}
```

- [ ] **Step 4: Create Toolbar**

```tsx
// client/src/components/Toolbar.tsx
import { useOfficeStore } from "../store.js";

export function Toolbar() {
  const projectName = useOfficeStore((s) => s.projectName);

  return (
    <div style={{
      height: 40, background: "#16213e", display: "flex",
      alignItems: "center", padding: "0 16px", borderBottom: "2px solid #0f3460",
    }}>
      <span style={{ color: "#e94560" }}>OFICINA</span>
      <span style={{ marginLeft: 12, color: "#53d8fb" }}>{projectName}</span>
    </div>
  );
}
```

- [ ] **Step 5: Create ConnectDialog**

```tsx
// client/src/components/ConnectDialog.tsx
import { useState } from "react";
import { useOfficeStore } from "../store.js";
import { SERVER_HOST, SERVER_PORT } from "@oficina/shared";

export function ConnectDialog() {
  const [path, setPath] = useState("");
  const [error, setError] = useState("");
  const setProject = useOfficeStore((s) => s.setProject);

  const handleConnect = async () => {
    setError("");
    try {
      const res = await fetch(`http://${SERVER_HOST}:${SERVER_PORT}/api/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error); return; }
      setProject(data.projectName, path, data.agents);
    } catch {
      setError("No se pudo conectar al servidor");
    }
  };

  return (
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center",
      justifyContent: "center", height: "100vh", gap: 16,
    }}>
      <h1 style={{ color: "#e94560", fontSize: 16 }}>OFICINA PIXELART</h1>
      <p style={{ color: "#53d8fb" }}>Conecta un proyecto</p>
      <input
        value={path}
        onChange={(e) => setPath(e.target.value)}
        placeholder="/ruta/al/proyecto"
        style={{
          width: 400, padding: 8, background: "#16213e", border: "2px solid #0f3460",
          color: "#e0e0e0", fontFamily: "inherit", fontSize: 10,
        }}
        onKeyDown={(e) => e.key === "Enter" && handleConnect()}
      />
      <button onClick={handleConnect} style={{
        padding: "8px 24px", background: "#e94560", border: "none",
        color: "#fff", fontFamily: "inherit", fontSize: 10, cursor: "pointer",
      }}>
        CONECTAR
      </button>
      {error && <p style={{ color: "#ff6b6b" }}>{error}</p>}
    </div>
  );
}
```

- [ ] **Step 6: Create SidePanel**

```tsx
// client/src/components/SidePanel.tsx
import { useOfficeStore } from "../store.js";

export function SidePanel() {
  const selectedId = useOfficeStore((s) => s.selectedAgentId);
  const agents = useOfficeStore((s) => s.agents);
  const selectAgent = useOfficeStore((s) => s.selectAgent);

  if (!selectedId) {
    return (
      <div style={{
        width: 280, background: "#16213e", borderLeft: "2px solid #0f3460",
        padding: 16, display: "flex", alignItems: "center", justifyContent: "center",
      }}>
        <p style={{ color: "#555", textAlign: "center" }}>
          Click en un agente para ver detalles
        </p>
      </div>
    );
  }

  const agent = agents.get(selectedId);
  if (!agent) return null;

  return (
    <div style={{
      width: 280, background: "#16213e", borderLeft: "2px solid #0f3460",
      padding: 16, overflowY: "auto",
    }}>
      <button onClick={() => selectAgent(null)} style={{
        background: "none", border: "none", color: "#e94560",
        fontFamily: "inherit", cursor: "pointer", marginBottom: 12,
      }}>
        [X] Cerrar
      </button>
      <h2 style={{ color: "#e94560", fontSize: 12, marginBottom: 8 }}>{agent.name}</h2>
      <p style={{ color: "#53d8fb", marginBottom: 4 }}>{agent.id}</p>
      <p style={{ marginBottom: 12 }}>{agent.personality}</p>
      <p style={{ marginBottom: 4 }}>Rol: {agent.role}</p>
      <p style={{ marginBottom: 4 }}>
        Estado: <span style={{
          color: agent.state === "done" ? "#4ade80" :
                 agent.state === "failed" ? "#ff6b6b" :
                 agent.state === "working" ? "#53d8fb" : "#888"
        }}>{agent.state.toUpperCase()}</span>
      </p>
      {agent.progress && (
        <div style={{ marginTop: 12 }}>
          <p style={{ marginBottom: 4 }}>{agent.progress.label}</p>
          <div style={{ background: "#1a1a2e", height: 12, borderRadius: 2 }}>
            <div style={{
              background: "#e94560", height: "100%", borderRadius: 2,
              width: `${(agent.progress.current / agent.progress.total) * 100}%`,
            }} />
          </div>
          <p style={{ marginTop: 4, fontSize: 8 }}>
            {agent.progress.current}/{agent.progress.total}
          </p>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 7: Create StatusBar**

```tsx
// client/src/components/StatusBar.tsx
import { useOfficeStore } from "../store.js";

export function StatusBar() {
  const agents = useOfficeStore((s) => s.agents);

  let idle = 0, working = 0, done = 0, failed = 0;
  for (const agent of agents.values()) {
    if (agent.state === "idle" || agent.state === "walking") idle++;
    else if (agent.state === "working") working++;
    else if (agent.state === "done") done++;
    else if (agent.state === "failed") failed++;
  }

  return (
    <div style={{
      height: 32, background: "#16213e", borderTop: "2px solid #0f3460",
      display: "flex", alignItems: "center", padding: "0 16px", gap: 24, fontSize: 9,
    }}>
      <span>{agents.size} agentes</span>
      <span style={{ color: "#888" }}>{idle} idle</span>
      <span style={{ color: "#53d8fb" }}>{working} working</span>
      <span style={{ color: "#4ade80" }}>{done} done</span>
      {failed > 0 && <span style={{ color: "#ff6b6b" }}>{failed} failed</span>}
    </div>
  );
}
```

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "feat: add React shell — App, Toolbar, ConnectDialog, SidePanel, StatusBar"
```

---

### Task 10: Client — Pixi.js Office Scene with Placeholder Sprites

**Files:**
- Create: `client/src/pixi/OfficeScene.tsx`
- Create: `client/src/pixi/positions.ts`
- Create: `client/src/pixi/AgentSprite.ts`

- [ ] **Step 1: Define office positions**

```ts
// client/src/pixi/positions.ts
import { SPRITE_SIZE } from "@oficina/shared";

export interface Position { x: number; y: number }

// Break room positions (where idle agents hang out) — top area
export const BREAK_ROOM_POSITIONS: Position[] = [
  { x: 80, y: 60 },   { x: 140, y: 60 },
  { x: 200, y: 60 },  { x: 260, y: 60 },
  { x: 110, y: 120 }, { x: 170, y: 120 },
  { x: 230, y: 120 }, { x: 290, y: 120 },
  { x: 140, y: 90 },  { x: 220, y: 90 },
];

// Cubicle positions (where working agents sit) — bottom area
export const CUBICLE_POSITIONS: Position[] = [
  { x: 60, y: 280 },  { x: 130, y: 280 },
  { x: 200, y: 280 }, { x: 270, y: 280 },
  { x: 340, y: 280 }, { x: 60, y: 360 },
  { x: 130, y: 360 }, { x: 200, y: 360 },
  { x: 270, y: 360 }, { x: 340, y: 360 },
];

export function getBreakRoomPosition(index: number): Position {
  return BREAK_ROOM_POSITIONS[index % BREAK_ROOM_POSITIONS.length];
}

export function getCubiclePosition(index: number): Position {
  return CUBICLE_POSITIONS[index % CUBICLE_POSITIONS.length];
}
```

- [ ] **Step 2: Create AgentSprite class (placeholder rectangles for now)**

```ts
// client/src/pixi/AgentSprite.ts
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import type { Agent } from "@oficina/shared";
import { SPRITE_SIZE } from "@oficina/shared";

const STATE_COLORS: Record<string, number> = {
  idle: 0x888888,
  walking: 0xffaa00,
  working: 0x53d8fb,
  done: 0x4ade80,
  failed: 0xff6b6b,
};

const AGENT_COLORS: Record<string, number> = {
  "flow-analyzer": 0x8b5cf6,
  "flow-docs": 0x3b82f6,
  "fiado-creation-agent": 0xf59e0b,
  "fiado-refactoring-agent": 0x6b7280,
  "test-generator": 0x10b981,
  "test-runner": 0xef4444,
  "test-debugger": 0x1f2937,
  "sentry-error-analyst": 0x6366f1,
};

export class AgentSpriteContainer extends Container {
  private body: Graphics;
  private nameLabel: Text;
  private stateIndicator: Graphics;
  private agent: Agent;
  private targetX: number;
  private targetY: number;

  constructor(agent: Agent, x: number, y: number) {
    super();
    this.agent = agent;
    this.x = x;
    this.y = y;
    this.targetX = x;
    this.targetY = y;

    // Body — colored rectangle placeholder
    this.body = new Graphics();
    const color = AGENT_COLORS[agent.id] ?? 0xaaaaaa;
    this.body.rect(-SPRITE_SIZE / 2, -SPRITE_SIZE / 2, SPRITE_SIZE, SPRITE_SIZE);
    this.body.fill(color);
    this.addChild(this.body);

    // State indicator — small circle
    this.stateIndicator = new Graphics();
    this.updateStateIndicator();
    this.addChild(this.stateIndicator);

    // Name label
    this.nameLabel = new Text({
      text: agent.name,
      style: new TextStyle({
        fontFamily: "Press Start 2P",
        fontSize: 6,
        fill: "#ffffff",
        align: "center",
      }),
    });
    this.nameLabel.anchor.set(0.5, 0);
    this.nameLabel.y = SPRITE_SIZE / 2 + 4;
    this.addChild(this.nameLabel);

    // Make interactive
    this.eventMode = "static";
    this.cursor = "pointer";
  }

  private updateStateIndicator(): void {
    this.stateIndicator.clear();
    const color = STATE_COLORS[this.agent.state] ?? 0x888888;
    this.stateIndicator.circle(SPRITE_SIZE / 2 - 4, -SPRITE_SIZE / 2 + 4, 4);
    this.stateIndicator.fill(color);
  }

  setTarget(x: number, y: number): void {
    this.targetX = x;
    this.targetY = y;
  }

  updateState(agent: Agent): void {
    this.agent = agent;
    this.updateStateIndicator();
  }

  tick(delta: number): void {
    const speed = 2 * delta;
    const dx = this.targetX - this.x;
    const dy = this.targetY - this.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist > speed) {
      this.x += (dx / dist) * speed;
      this.y += (dy / dist) * speed;
    } else {
      this.x = this.targetX;
      this.y = this.targetY;
    }
  }
}
```

- [ ] **Step 3: Create OfficeScene component**

```tsx
// client/src/pixi/OfficeScene.tsx
import { useEffect, useRef } from "react";
import { Application, Graphics } from "pixi.js";
import { useOfficeStore } from "../store.js";
import { AgentSpriteContainer } from "./AgentSprite.js";
import { getBreakRoomPosition, getCubiclePosition } from "./positions.js";

export function OfficeScene() {
  const containerRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const spritesRef = useRef<Map<string, AgentSpriteContainer>>(new Map());

  const agents = useOfficeStore((s) => s.agents);
  const selectAgent = useOfficeStore((s) => s.selectAgent);

  // Init Pixi app
  useEffect(() => {
    const container = containerRef.current;
    if (!container || appRef.current) return;

    const app = new Application();

    app.init({
      resizeTo: container,
      background: 0x1a1a2e,
      antialias: false,
    }).then(() => {
      container.appendChild(app.canvas);
      appRef.current = app;

      // Draw simple office background
      const bg = new Graphics();
      // Break room area
      bg.rect(20, 20, 400, 180);
      bg.fill(0x16213e);
      bg.stroke({ color: 0x0f3460, width: 2 });
      // Cubicle area
      bg.rect(20, 220, 400, 200);
      bg.fill(0x0f3460);
      bg.stroke({ color: 0x16213e, width: 2 });
      app.stage.addChild(bg);

      // Game loop
      app.ticker.add((ticker) => {
        for (const sprite of spritesRef.current.values()) {
          sprite.tick(ticker.deltaTime);
        }
      });
    });

    return () => {
      app.destroy(true);
      appRef.current = null;
    };
  }, []);

  // Sync agents to sprites
  useEffect(() => {
    const app = appRef.current;
    if (!app) return;

    let cubicleIndex = 0;
    let idleIndex = 0;

    for (const [id, agent] of agents) {
      let sprite = spritesRef.current.get(id);

      if (!sprite) {
        const pos = getBreakRoomPosition(idleIndex);
        sprite = new AgentSpriteContainer(agent, pos.x, pos.y);
        sprite.on("pointertap", () => selectAgent(id));
        spritesRef.current.set(id, sprite);
        app.stage.addChild(sprite);
      }

      sprite.updateState(agent);

      if (agent.state === "idle" || agent.state === "walking") {
        const pos = getBreakRoomPosition(idleIndex++);
        sprite.setTarget(pos.x, pos.y);
      } else {
        const pos = getCubiclePosition(cubicleIndex++);
        sprite.setTarget(pos.x, pos.y);
      }
    }

    // Remove sprites for agents that no longer exist
    for (const [id, sprite] of spritesRef.current) {
      if (!agents.has(id)) {
        app.stage.removeChild(sprite);
        spritesRef.current.delete(id);
      }
    }
  }, [agents, selectAgent]);

  return <div ref={containerRef} style={{ width: "100%", height: "100%" }} />;
}
```

- [ ] **Step 4: Wire OfficeScene into App.tsx**

Replace the full `App.tsx` with:

```tsx
// client/src/App.tsx
import { useOfficeStore } from "./store.js";
import { Toolbar } from "./components/Toolbar.js";
import { ConnectDialog } from "./components/ConnectDialog.js";
import { SidePanel } from "./components/SidePanel.js";
import { StatusBar } from "./components/StatusBar.js";
import { OfficeScene } from "./pixi/OfficeScene.js";

export function App() {
  const projectName = useOfficeStore((s) => s.projectName);

  if (!projectName) return <ConnectDialog />;

  return (
    <>
      <Toolbar />
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        <OfficeScene />
        <SidePanel />
      </div>
      <StatusBar />
    </>
  );
}
```

- [ ] **Step 5: Verify app runs end-to-end**

```bash
cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart
npm run dev
# Open http://localhost:5173
# Enter a project path (e.g., fiado-user-wallet-app path)
# Should see colored rectangles in the office
```

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: add Pixi.js office scene with placeholder agent sprites and movement"
```

---

### Task 11: Placeholder Asset Structure

**Files:**
- Create: `assets/sprites/placeholder.png` (or generate programmatically)

For the MVP, the `AgentSprite.ts` already draws colored rectangles. This task creates a simple script that generates proper placeholder PNGs for future sprite replacement.

- [ ] **Step 1: Create asset generation script**

```ts
// scripts/generate-placeholders.ts
// This is optional — the colored rectangles in AgentSprite.ts work for MVP.
// When ready, replace with actual pixel art spritesheets.
```

For now, skip actual PNG generation. The code draws rectangles directly. Mark this as a future task for when actual sprites are created.

- [ ] **Step 2: Commit with assets directory structure**

```bash
mkdir -p assets/sprites assets/office assets/fonts
touch assets/sprites/.gitkeep assets/office/.gitkeep assets/fonts/.gitkeep
git add -A
git commit -m "chore: add asset directory structure for sprites, office, and fonts"
```

---

### Task 12: End-to-End Smoke Test

**Files:** None new — testing existing integration.

- [ ] **Step 1: Start server**

```bash
cd /Users/danielsantiagogiraldogomez/Development/oficina-pixelart
npm run dev -w server &
```

- [ ] **Step 2: Start client**

```bash
npm run dev -w client &
```

- [ ] **Step 3: Open browser and connect to Fiado project**

Open `http://127.0.0.1:5173` and enter:
```
/Users/danielsantiagogiraldogomez/Development/fiado-user-wallet-app
```

Expected:
- Toolbar shows "fiado-user-wallet-app"
- Colored rectangles appear in the break room area (8 agents from Fiado)
- Clicking a rectangle opens the side panel with agent name, personality, role
- Status bar shows "8 agentes, 8 idle"

- [ ] **Step 4: Test hook endpoint**

```bash
curl -X POST http://127.0.0.1:4800/api/hooks/agent-event \
  -H 'Content-Type: application/json' \
  -d '{"event":"agent:start","agentId":"test-generator","projectPath":"/test","payload":{}}'
```

Expected: The test-generator rectangle should move from break room to cubicle area and show blue state indicator.

- [ ] **Step 5: Commit any fixes from smoke test**

```bash
git add -A
git commit -m "fix: adjustments from end-to-end smoke test"
```

---

## Summary

| Task | Description | Est. |
|------|-------------|------|
| 1 | Project scaffolding (monorepo, packages, deps) | 5 min |
| 2 | Shared types, personalities, constants | 3 min |
| 3 | Server — Project scanner + tests | 5 min |
| 4 | Server — State manager + WS broadcaster | 3 min |
| 5 | Server — File watcher (Chokidar) | 3 min |
| 6 | Server — Express routes + tests | 5 min |
| 7 | Server — Entry point (includes CORS) | 2 min |
| 8 | Client — Zustand store + WS client | 3 min |
| 9 | Client — React shell (all components) | 5 min |
| 10 | Client — Pixi.js office scene + sprites | 5 min |
| 11 | Placeholder asset structure | 1 min |
| 12 | End-to-end smoke test | 5 min |

**Total: 12 tasks, ~45 min estimated**

**Deferred to follow-up (spec Phase 1 polish):**
- Hover tooltip on agents
- Speech bubble with current task on working agents
- Progress bar above agents in Pixi canvas
- Random idle behaviors (movement every 5-10s)
- Horizontal scroll for >10 agents
