# Sidebar Redesign + Terminal + Editor + Stash Manager

## Goal

Replace the horizontal tab bar with a sidebar + chat tab bar hybrid layout. Add three new features: integrated terminal (command runner), Monaco code editor, and visual stash manager. Reduce visual clutter while adding more functionality.

## Context

The platform currently has 7+ fixed tabs (Chat, Directorio, Git, Estado, Memoria, Workflows, Build) plus dynamic agent tabs. The tab bar is crowded and does not scale. Users must open external programs (terminal, VS Code) for common tasks.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Navigation pattern | Sidebar icons + chat tab bar | VS Code-proven pattern; sidebar for tools, tabs for conversations |
| Sidebar ↔ tab bar | Mutually exclusive | One thing at a time, simple mental model |
| Terminal level | Command runner (no PTY) | Covers 90% of use cases, simple to implement |
| Editor | Monaco Editor | Professional syntax highlighting, search, undo/redo |
| Stash location | Inside Branches panel | Stash is contextually tied to branch switching |
| Stash language | Friendly Spanish | "Cambios guardados" not "Stash" — intuitive for non-git-experts |
| Branch in StatusBar | Bottom left, clickeable | Standard pattern (VS Code, JetBrains) |
| Notification strategy | Badges, no auto-switch | Non-interruptive; user stays where they are |
| Open files | One at a time | Keep simple, no file tabs complexity |

## Layout

```
+--------------------------------------------------+
|  Toolbar (proyecto, conexion, debug)             |
+--+-----------------------------------------------+
|  | [Chat] [agent-1] [agent-2 x]     tab bar     |
|  +-----------------------------------------------+
|  |                                               |
|XX|                                               |
|XX|         Contenido central                     |
|XX|         (chat, agente, o seccion sidebar)     |
|XX|                                               |
|XX|                                               |
|  |                                               |
+--+-----------------------------------------------+
| branch main . 2 cambios                          |
+--------------------------------------------------+
```

XX = sidebar icons (vertical)

### Navigation Rules

- Click sidebar icon -> shows that section in center, deselects any active tab
- Click tab (Chat/agent) -> deselects sidebar, shows conversation
- Escape -> always returns to Chat
- Only one thing active at a time (sidebar section OR tab)

## Sidebar Sections

| Icon | Section | Contains | Shortcut | Badge |
|------|---------|----------|----------|-------|
| folder | Proyecto | Directorio + Editor | Ctrl+1 | - |
| git | Git | Estado/Staging, Branches+Stash, Historial, PRs, Issues | Ctrl+2 | - |
| chart | Monitor | Estado agentes, Memoria | Ctrl+3 | Pending memories count |
| gear | Workflows | Editor visual, Ejecucion | Ctrl+4 | Active workflows count |
| hammer | Build | Tests, Build | Ctrl+5 | Status indicator |
| terminal | Terminal | Command runner | Ctrl+backtick | New output indicator |

## Feature 1: Terminal (Command Runner)

### UI

```
+------------------------------------------+
|  TERMINAL                          [trash]|
+------------------------------------------+
|  $ npm test                              |
|  > vitest run                            |
|  OK github-api.test.ts (7 tests)        |
|  OK git-staging.test.ts (3 tests)       |
|  Tests: 10 passed                        |
|                                          |
|  $ git log --oneline -5                  |
|  c12139b feat: update capabilities       |
|                                          |
+------------------------------------------+
|  $ _                            [Stop]   |
+------------------------------------------+
```

### Behavior

- Enter executes command in project directory
- Output accumulates with scroll (like a real terminal)
- ANSI color codes rendered (test output, git diff, etc.)
- Trash button clears all output
- Stop button (visible only during execution) sends SIGTERM
- Command history via arrow keys (up/down)
- Interactive programs (vim, less, top) not supported — show warning if detected

### Backend

- Terminal output streams via the **existing WebSocket** connection (new event type `terminal:output`). This reuses the project's WS infrastructure instead of adding SSE complexity.
- `POST /api/terminal/exec` — spawns process via `child_process.spawn`, streams stdout/stderr chunks through WS as `terminal:output` events
- `POST /api/terminal/kill` — sends SIGTERM to active process
- `cwd` set to connected project path
- Basic command validation: reject dangerous patterns (`rm -rf /`, `sudo`, etc.)
- Output buffer capped at 1000 lines (client-side) to prevent memory issues with long-running commands
- ANSI rendering must sanitize HTML to prevent XSS from crafted terminal output

## Feature 2: Code Editor (Monaco)

### UI

```
+------------------------------------------+
|  folder src/store.ts         [save] [x]  |
+------------------------------------------+
|  1 | import { create } from "zustand";   |
|  2 | import { persist } from "zustand/   |
|  3 |                                     |
|  4 | interface AppState {                |
|  5 |   projectPath: string | null;       |
|  6 |   agents: Map<string, Agent>;       |
|  7 | }                                   |
+------------------------------------------+
|  TypeScript . Ln 4, Col 1 . UTF-8       |
+------------------------------------------+
```

### Behavior

- Opens files from: Directorio (click), Git diffs ("Abrir en editor"), Chat (file references)
- Monaco Editor with: syntax highlighting (auto-detect by extension), line numbers, Ctrl+F search, undo/redo, auto-indentation
- Ctrl+S saves file
- Modified indicator (dot) in title when unsaved changes
- Dark theme matching platform aesthetic
- One file at a time (no file tabs)

### Navigation within Proyecto section

- Proyecto section has two views: **Directorio** (file tree) and **Editor** (open file)
- Click file in Directorio -> switches to Editor view
- Back button in Editor -> returns to Directorio
- If file is modified and user navigates away -> prompt to save or discard

### Backend

- `GET /api/editor/read?path=<relative-path>` — read file content (namespaced under `/editor` to avoid confusion with existing `/api/files` listing endpoint)
- `POST /api/editor/write` — save file `{ path: string, content: string }`
- Path validation: must be within project directory (prevent directory traversal)
- File size limit: reject files > 1MB (not suitable for editor)

### Error states

- File not found: show "Archivo no encontrado" message with back button
- Save fails (permissions): show error toast, keep editor content intact
- Binary file detected: show "Este archivo no se puede editar" with back button
- File changed externally while editing: on save, compare mtime and warn if stale

### Monaco lazy loading

- Use `@monaco-editor/react` with dynamic `import()` to avoid impacting initial bundle size
- Monaco loads on first editor open, not on app start

## Feature 3: Stash Manager (inside Branches)

### UI

```
+------------------------------------------+
|  BRANCHES                                |
|  ----------------------------------------|
|  * main (actual)                         |
|  o feature/login                         |
|  o fix/auth-bug                          |
|                                          |
|  CAMBIOS GUARDADOS (2)                   |
|  ----------------------------------------|
|  +--------------------------------------+|
|  | box "Ajustes login"        hace 2h   ||
|  |    3 archivos . desde main           ||
|  |    [Restaurar] [Ver] [Eliminar]      ||
|  +--------------------------------------+|
|  +--------------------------------------+|
|  | box "WIP navbar"          hace 1d    ||
|  |    1 archivo . desde feature/nav     ||
|  |    [Restaurar] [Ver] [Eliminar]      ||
|  +--------------------------------------+|
|                                          |
|  [+ Guardar cambios actuales]            |
+------------------------------------------+
```

### Friendly Language

| Git term | UI label |
|----------|----------|
| Stash | Cambios guardados |
| git stash push | Guardar cambios actuales |
| git stash pop | Restaurar |
| git stash show | Ver |
| git stash drop | Eliminar |

### Flows

**Save current changes:**
1. Click [+ Guardar cambios actuales]
2. Input appears with placeholder "Describe que estabas haciendo..."
3. Enter saves -> `git stash push -m "<message>"`
4. Button disabled if no changes (tooltip: "No hay cambios para guardar")

**Restore:**
1. Click [Restaurar] -> applies changes to current branch
2. Stash is removed after successful restore (git stash pop)
3. If conflicts arise -> shows warning, conflicts appear in staging panel

**View:**
1. Click [Ver] -> expands inline showing files and diffs
2. Reuses diff components from StagingPanel

**Delete:**
1. Click [Eliminar] -> confirmation dialog
2. On confirm -> `git stash drop stash@{index}`

### Backend

Replaces the existing `POST /api/git/stash` (action-based) endpoint with dedicated REST-style routes:

- `GET /api/git/stash/list` — list stashes with message, date, file count, branch
- `POST /api/git/stash/save` — `{ message: string }` -> `git stash push -m`
- `POST /api/git/stash/apply` — `{ index: number }` -> `git stash pop stash@{index}`
- `POST /api/git/stash/drop` — `{ index: number }` -> `git stash drop stash@{index}`
- `GET /api/git/stash/show?index=N` — files and diffs for stash entry

The old `/api/git/stash` POST route is removed during migration.

## StatusBar Enhancement

### Current branch display

```
+--------------------------------------------------+
| git-icon main . 2 cambios                   ...  |
+--------------------------------------------------+
```

- Left side: branch icon + branch name + change count
- Branch name is clickeable -> navigates to sidebar Git > Branches
- Change count updates via existing git status polling
- Right side: existing status bar content (connection, etc.)

### Backend

- Branch name obtained from existing `/api/git/status` endpoint (no new endpoint needed)

## Component Architecture

### New components

| Component | File | Responsibility |
|-----------|------|---------------|
| Sidebar | `Sidebar.tsx` | Icon bar, active state, badges, click handlers |
| TerminalPanel | `TerminalPanel.tsx` | Command input, output display, ANSI rendering, history |
| CodeEditor | `CodeEditor.tsx` | Monaco wrapper, save/open, language detection |
| ProjectPanel | `ProjectPanel.tsx` | Container alternating Directorio <-> Editor views |
| MonitorPanel | `MonitorPanel.tsx` | Container grouping agent status + memory |
| StashManager | `StashManager.tsx` | Stash list, save/restore/view/delete UI |

### Modified components

| Component | Change |
|-----------|--------|
| MainPanel.tsx | Rewrite layout: sidebar left + tab bar top + central content |
| Toolbar.tsx | Remove fixed tabs, keep only project bar |
| StatusBar.tsx | Add branch name (left), clickeable |
| BranchManager.tsx | Integrate StashManager below branch list |
| store.ts | Add: activeSidebarSection, openFilePath, terminalHistory |

### Store changes

```typescript
// New state
activeSidebarSection: SidebarSection | null;  // 'proyecto' | 'git' | 'monitor' | 'workflows' | 'build' | 'terminal' | null
activeTab: string;                             // 'chat' | agent process id — moved from MainPanel local state to store for mutual exclusion
openFilePath: string | null;                   // currently open file in editor
terminalHistory: string[];                     // command history (not persisted — may contain sensitive commands)
currentBranch: string | null;                  // current git branch name for StatusBar

// New actions
setActiveSidebarSection: (section: SidebarSection | null) => void;
setActiveTab: (tab: string) => void;
setOpenFilePath: (path: string | null) => void;
addTerminalCommand: (cmd: string) => void;
setCurrentBranch: (branch: string | null) => void;
```

Navigation logic: `setActiveSidebarSection(section)` also sets `activeTab` to `null`. `setActiveTab(tab)` also sets `activeSidebarSection` to `null`. This ensures mutual exclusion. `activeTab` defaults to `'chat'` on initial load.

`currentBranch` is updated from the existing enhanced git status endpoint (no new endpoint needed — reuse `/api/git/status` which already returns branch info).

## API Endpoints Summary

### Terminal

| Method | Path | Purpose |
|--------|------|---------|
| POST | /api/terminal/exec | Execute command, stream output via WS |
| POST | /api/terminal/kill | Kill active process |

### Editor

| Method | Path | Purpose |
|--------|------|---------|
| GET | /api/editor/read | Read file content |
| POST | /api/editor/write | Save file content |

### Stash

| Method | Path | Purpose |
|--------|------|---------|
| GET | /api/git/stash/list | List all stashes |
| POST | /api/git/stash/save | Save current changes |
| POST | /api/git/stash/apply | Restore stash |
| POST | /api/git/stash/drop | Delete stash |
| GET | /api/git/stash/show | Show stash files and diffs |

### StatusBar

Branch name obtained from existing `/api/git/status` endpoint (no new endpoint needed).

## Dependencies

| Package | Purpose |
|---------|---------|
| monaco-editor + @monaco-editor/react | Code editor |
| ansi-to-html | Render ANSI colors in terminal output |

## Security

- File read/write paths validated against projectPath (prevent directory traversal)
- Terminal exec limited to project cwd
- Terminal rejects dangerous command patterns (rm -rf /, sudo, etc.)
- File size limit for editor: 1MB max

## Keyboard Shortcuts (Updated)

| Shortcut | Action |
|----------|--------|
| Ctrl+1 | Sidebar: Proyecto |
| Ctrl+2 | Sidebar: Git |
| Ctrl+3 | Sidebar: Monitor |
| Ctrl+4 | Sidebar: Workflows |
| Ctrl+5 | Sidebar: Build |
| Ctrl+` | Sidebar: Terminal |
| Escape | Return to Chat |
| Ctrl+Tab | Cycle agent tabs |
| Ctrl+Shift+Tab | Cycle agent tabs backwards |
| Ctrl+S | Save file (when editor is open) |
| Ctrl+L | Clear chat and stop CLI |

## Capabilities Panel Update

Add/update these sections in the capabilities modal:
- Update navigation section with sidebar + shortcuts
- Add Terminal section
- Add Editor section
- Update Git section to include Stash manager
- Update StatusBar description
