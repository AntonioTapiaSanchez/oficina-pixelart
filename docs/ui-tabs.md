# UI Tabs & Components

## Tab Bar (MainPanel.tsx)

| Tab | Shortcut | Component | Description |
|-----|----------|-----------|-------------|
| Chat | Ctrl+1 | `ChatPanel` | Main CLI chat with Claude |
| Directorio | Ctrl+2 | `DirectoryView` | Agent directory by floor, launch agents |
| Git | Ctrl+3 | `GitPanel` | Git status, branches, history, PRs |
| Estado | Ctrl+4 | `GlobalReport` | Project health, floor cards, agent stats |
| Memoria | — | `MemoryPanel` | Project memory files + pending learnings |
| Workflows | — | `WorkflowPanel` | Workflow list, visual editor, execution |
| Build | — | `BuildPanel` | Test runner + build status |
| *Agent tabs* | Ctrl+Tab | `AgentTab` | Dynamic tabs per running agent |

## Chat Tab Features

| Feature | How |
|---------|-----|
| Send message | Type + Enter |
| New line | Shift+Enter |
| Attach image | Paste (Ctrl+V), drag & drop, or clip button |
| Reference file | Type `@` then filename |
| Message history | Arrow Up/Down when input is empty |
| New chat | `+` button |
| Previous sessions | Clock button (when chat empty) |
| Permit all | Green checkmark button |
| Rewind | Orange undo button (shows checkpoint count) |
| Inline checkpoints | "Volver aqui" buttons between messages |
| Fork session | `POST /api/cli/fork` (no UI button yet) |
| Change model | `M` button |
| DiffView | Auto-expanded for Edit operations (red/green) |
| Tool output | Collapsible output panels |

## Git Tab Sub-tabs

| Sub-tab | Component | Features |
|---------|-----------|----------|
| Estado | (inline) | Branch name, changed files, commit, revert |
| Branches | `BranchManager` | Create, switch, merge, delete, stash |
| Historial | `CommitHistory` | Expandable commits with inline file diffs |
| PRs | `PullRequests` | List PRs, expand for detail/diff, "Analizar con IA" button |

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| Ctrl+1/2/3/4 | Switch main tabs |
| Ctrl+L | Clear chat + stop CLI |
| Ctrl+Tab | Cycle agent tabs forward |
| Ctrl+Shift+Tab | Cycle agent tabs backward |
| Escape | Return to Chat tab |
| Enter | Send message |
| Shift+Enter | New line in input |
| Arrow Up/Down | Message history |

## Color Scheme (Dark Theme)

| Token | Color | Usage |
|-------|-------|-------|
| Primary text | `#e8dcc8` | Main content |
| Secondary text | `#b8a88a` | Labels, descriptions |
| Muted text | `#8b7355` | Timestamps, meta |
| Accent | `#c67b5c` | PR numbers, highlights |
| Success | `#4ade80` | Additions, approved, passing |
| Error | `#f87171` | Deletions, rejected, failing |
| Warning | `#facc15` | Draft, pending, modified |
| Info | `#22d3ee` | Diff hunk headers |
| Purple | `#818cf8` | Analyze button, model selector |
