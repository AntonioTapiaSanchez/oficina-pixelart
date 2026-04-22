# Oficina Pixelart — Project Conventions

## Overview

Local web app that visualizes Claude Code agents as pixel-art characters in an animated side-view building. Connects to any project directory, discovers agents, and shows their activity in real time.

## Tech Stack

| Technology | Version | Purpose |
|-----------|---------|---------|
| TypeScript | 5.7+ | Language for all packages |
| Pixi.js | 8.6+ | 2D rendering engine (canvas) |
| React | 19+ | UI chrome (toolbar, panels) |
| Zustand | 5+ | Client state management |
| Express | 5+ | API server |
| ws | 8+ | WebSocket server |
| Chokidar | 4+ | File system watching |
| Vite | 6+ | Client dev server & bundler |
| Vitest | 3+ | Testing framework |

## Architecture

```
oficina-pixelart/
  shared/src/        # Types, constants, personality map (shared between server & client)
  server/src/        # Express + WS + Chokidar (port 4800)
  client/src/        # Vite + React + Pixi.js (port 5173)
    components/      # React UI components (Toolbar, SidePanel, StatusBar, ConnectDialog)
    pixi/            # Pixi.js scene, sprites, background, positions
    store.ts         # Zustand store with persist
    ws-client.ts     # WebSocket client with auto-reconnect
  client/public/
    sprites/         # Character spritesheets and tile assets
```

## Monorepo

npm workspaces: `shared`, `server`, `client`. Always build shared first.

```bash
npm run dev          # Start both server and client
npm test -w server   # Run server tests
npm run build        # Build all packages
```

## Pixi.js Conventions

### Sprites
- RPG Maker format: **96x96 frames** (288x384 sheets, 3 cols × 4 rows)
- Scale: **1x** (renders at 96x96 on screen, frame size derived dynamically from texture)
- Anchor at feet: `anchor.set(0.5, 1)` so sprites stand ON the floor
- Use `AnimatedSprite` for character animations
- Use `BitmapText` for floor labels and agent names (better performance than Text)

### Scene Structure
- `Application` → `stage` → `backgroundContainer` → `agentContainer`
- Background is static, drawn once
- Agents are in a separate container for proper z-ordering
- Never use `resizeTo` in Pixi v8 (broken with divs) — compute size manually

### Texture Management
- Load textures via `Assets.load()` (async)
- Extract frames with `new Texture({ source, frame: Rectangle })`
- Cache loaded frames per character to avoid reloading

### React + Pixi.js Integration
- **No StrictMode** (Pixi v8 crashes on double-mount destroy)
- Pixi app lives in a `useRef`, initialized once in `useEffect`
- Never destroy the Pixi app on cleanup (persist across React lifecycle)
- Use Zustand `getState()` inside Pixi callbacks (not hooks)

## Zustand Conventions

- Use `persist` middleware for project path (survives page reload)
- `partialize` to only persist what's needed (not agents — they refresh on reconnect)
- Agents stored as `Map<string, Agent>` in memory, NOT persisted
- Use `getState()` for accessing store outside React components (e.g., in WebSocket handlers)

## Server Conventions

- Bind to `127.0.0.1:4800` for security (localhost only)
- CORS allows both `localhost:5173` and `127.0.0.1:5173`
- Routes return early with explicit `res.json()` / `res.status()` — no implicit returns
- Use `gray-matter` to parse agent `.md` files with YAML front matter

## Building Layout (Terraria-style side-view)

```
[ROOF]  — "FIADO TESTING & QUALITY" sign
[4F]    — Debugging:  test-debugger, sentry-analyst
[3F]    — Testing:    test-generator, test-runner
[2F]    — Desarrollo: fiado-creation, fiado-refactoring
[1F]    — Analisis:   flow-analyzer, flow-docs
[PB]    — Lobby:      all agents when idle
```

Floor height is computed dynamically to fill the entire canvas.

## Agent States

| State | Location | Animation | Indicator Color |
|-------|----------|-----------|----------------|
| idle | Lobby (PB) | idle breathing | gray |
| walking | transitioning | directional walk | yellow |
| working | assigned floor desk | walk cycle | cyan |
| done | assigned floor desk | idle | green |
| failed | assigned floor desk | idle | red |

## File Naming

- Components: `PascalCase.tsx` (e.g., `SidePanel.tsx`)
- Pixi modules: `PascalCase.ts` (e.g., `AgentSprite.ts`, `OfficeBackground.ts`)
- Types/utils: `camelCase.ts` (e.g., `positions.ts`, `store.ts`)
- Tests: `*.test.ts` colocated in `tests/` directory

## Git

- Branch: `main`
- Commit messages: conventional commits (`feat:`, `fix:`, `chore:`, `refactor:`)
- Always include `Co-Authored-By: Claude Opus 4.6 (1M context) <noreply@anthropic.com>`

## Superpowers, Context7, and Oficina Agents — Integration Rules

This project has its own specialized agents with project-specific rules, personalities, and tools.
External plugins (superpowers, context7) provide **methodology and knowledge** but NEVER control execution.

### The separation

| System | Provides | Example |
|--------|----------|---------|
| **superpowers** | Reasoning patterns — WHEN to parallelize, HOW to debug, WHAT order to work | "You have 3 independent failures, dispatch one agent per domain" |
| **context7** | Up-to-date library documentation and code examples | "Here's how Pixi.js v8 Assets.load() works" |
| **oficina agents** | Execution — agents that know THIS project's rules, conventions, and constraints | Agent runs tests with project's test config, follows CSS variable rules, etc. |

### CRITICAL: All execution goes through oficina agents

**NEVER use the native `Agent` tool for task execution.** Oficina agents already have:
- Project conventions (CSS variables, Lucide icons, JetBrains Mono, etc.)
- Git rules (git add only, no commit — user decides)
- MCP tools (Asana, GitHub, HTTP, office awareness)
- Personality and team awareness

The native `Agent` tool creates blank subprocesses that know NONE of this.

**When superpowers says "dispatch an agent"** → use `dispatchAgent` MCP tool
**When superpowers says "dispatch a code reviewer"** → use `dispatchAgent` MCP tool with the closest matching agent
**When superpowers says "dispatch an implementer"** → use `dispatchAgent` MCP tool with the agent whose specialty matches

### Allowed uses of native Agent tool

Only for tasks that are NOT project execution:
- `subagent_type=Explore` — codebase exploration/search (read-only, no edits)
- `subagent_type=Plan` — architecture planning (read-only, no edits)
- Quick research that no oficina agent covers

### How to use superpowers methodology with oficina agents

**brainstorming, writing-plans** → Follow the methodology, then pass the result through `project-architect` for validation:
```
1. superpowers:brainstorming → produces spec
2. dispatchAgent("project-architect", "Validate this spec: [spec content]")
3. If NEEDS_CHANGES → apply corrections, re-validate
4. If APPROVED → proceed to writing-plans
5. superpowers:writing-plans → produces plan
6. dispatchAgent("project-architect", "Validate this plan: [plan content]")
7. If NEEDS_CHANGES → apply corrections, re-validate
8. If APPROVED → proceed to execution
```

**test-driven-development, systematic-debugging** → Follow the reasoning pattern, but if the task maps to an oficina agent (test-runner, test-debugger, etc.), dispatch that agent with TDD/debugging instructions in the prompt

**dispatching-parallel-agents** → Use `dispatchAgent` × N in parallel:
```
1. getOfficeAgents → discover available agents
2. Map each independent task to the best agent
3. dispatchAgent × N (one call per task, all in parallel)
4. getAgentResult × N to poll completion
5. Synthesize results
```

**subagent-driven-development** → Same pattern: each plan task dispatches to the oficina agent whose specialty matches. The implementer IS the oficina agent, not a generic subprocess.

**requesting-code-review** → Dispatch `project-architect` for project-convention review, or the oficina agent that best covers the domain

**verification-before-completion, receiving-code-review, finishing-a-development-branch** → These don't dispatch agents. Follow their methodology directly.

### The project-architect validation gate

`project-architect` is a built-in agent that validates proposals against the REAL project. It:
- Maintains **persistent memory** of project conventions (first run: deep scan, subsequent: cached)
- Validates specs, plans, and agent definitions against CLAUDE.md, code patterns, and project structure
- Emits `APPROVED` or `NEEDS_CHANGES` with specific corrections
- Updates its memory with new conventions and user preferences over time

**When to use it:**
- After writing a spec (brainstorming output)
- After writing an implementation plan
- After creating/updating an agent definition
- When unsure if a proposed approach fits the project

### Prompt quality for dispatched agents

Each `dispatchAgent` prompt must be:
- **Self-contained**: all context the agent needs, no references to conversation history
- **Scoped**: specific files/directories, not "fix everything"
- **Constrained**: what NOT to touch, what NOT to do
- **Output-directed**: what to return when done
- **Methodology-aware**: if superpowers suggests TDD, include "use TDD approach" in the prompt

## Language

- Code: English
- UI text: Spanish (labels, status, etc.)
- Comments: English
