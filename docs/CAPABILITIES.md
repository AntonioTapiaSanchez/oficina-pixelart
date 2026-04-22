# Oficina Pixelart — Platform Capabilities

## Asana Integration

### Dashboard (Tab Asana > Tablero)
- **Kanban board** with all project sections as columns (Backlog → Autorizadas → Desarrollo → Completado → Revisión → Pruebas → Certificadas)
- **Drag & drop** tasks between columns — moves them in Asana automatically
- **Collapsible columns** — double-click header to collapse, click to expand
- **Reorderable columns** — drag column headers to rearrange (persisted in localStorage)
- **Expandable cards** — click chevron for inline preview (description, subtasks, comments)
- **Task detail view** — click task name for full detail with actions
- **Direct refresh** — "Actualizar" button calls Asana API directly from server (no agent needed)
- **Data persists** — cached to disk, survives server restarts, restored on page reload

### Task Actions (from detail view)
- **Complete** — mark task as done in Asana
- **Move section** — change workflow stage via section picker
- **Comment** — add comments directly from the app
- **Analyze with team** — send task to main chat for agent-driven analysis

### PM Assistant — Niobe (asana-pm agent)
- **Intelligent analysis** — identifies risks, stale tasks, overdue items, workload imbalance
- **Recommendations** — prioritizes work based on urgency, impact, and dependencies
- **Task management** — creates tasks, moves between sections, assigns, updates deadlines
- **Cross-referencing** — relates Asana tasks with current code activity
- **Proactive detection** — flags abandoned tasks, missing deadlines, stuck work
- Sections discovered dynamically via API (not hardcoded)

### Configuration
- Requires `ASANA_ACCESS_TOKEN` environment variable (Personal Access Token from https://app.asana.com/0/my-apps)

---

## Daily Activity Log

### How it works
- **JSONL file per day** in `server/data/activity/` — one JSON line per event
- Records: agent dispatches, completions, cancellations, errors, timeouts
- **Server auto-logs** agent terminations (cancel, error, crash) even if agent can't report
- **Agents log** their own completions via `reportActivity` MCP tool
- Files never auto-deleted — serve as historical reference

### Activity Digest
- Injected into main chat's system prompt at each message
- Compact summary of last 8 hours (max 20 entries)
- Includes pending items from yesterday for continuity

### UI (Monitor Tab > Registro)
- Chronological timeline of all office activity
- Color-coded status badges (success, partial, cancelled, error)
- Real-time updates via WebSocket

---

## Johnny's Workspace (Desk)

### Notes (ops + user)
- **Operational notes** — auto-created by the main chat for internal tracking
- **User notes** — dictated by the user ("anota que...")
- Stored in `server/data/johnny/ops/` and `server/data/johnny/user/`

### Reminders
- Created via chat ("recuérdame el viernes...")
- Trigger check every 5 minutes on the server
- Surfaced in main chat's context when due

### Pending Decisions
- Registered when something needs resolution
- Tracked until explicitly resolved

### Lists
- User-created checklists with done/not-done items

### UI (Monitor Tab > Escritorio)
- Inner tabs: Notas | Recordatorios | Decisiones | Listas
- Read-only view — all actions go through chat

### Configuration
- No external tokens needed — local storage only

---

## Context Injection (Main Chat)

The main chat (gerente) receives dynamic context at each message:
- **Activity digest** — what agents did today
- **Pending from yesterday** — unfinished work
- **Workspace summary** — notes, reminders, decisions

This allows the gerente to make informed recommendations without loading full conversation history.

---

## Environment Variables

| Variable | Service | Enables |
|----------|---------|---------|
| `ASANA_ACCESS_TOKEN` | Asana | Dashboard, task management, PM assistant |
| `GITHUB_TOKEN` | GitHub | PR management, issue tracking, code search |
| `POSTMAN_API_KEY` | Postman | Collection browsing, API testing |
| `ANTHROPIC_API_KEY` | Anthropic | Dynamic sprite phrase generation |

All optional — features degrade gracefully if not set.
For development: export in shell or use `.env` file.
For production (Tauri): system environment variables.
Future: in-app settings screen for token configuration.
