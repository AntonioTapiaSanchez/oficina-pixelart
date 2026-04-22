# Architecture

## System Overview

```
┌─────────────────────────────────────────────────────────────┐
│                     CLIENT (port 5173)                       │
│  React 19 + Pixi.js 8 + Zustand 5                          │
│                                                              │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐       │
│  │ Chat Tab │ │ Git Tab  │ │Workflows │ │ Estado   │       │
│  │(CLI chat)│ │(PRs,diff)│ │(editor)  │ │(floors)  │       │
│  └────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘       │
│       │             │            │             │              │
│  ┌────┴─────────────┴────────────┴─────────────┴─────┐      │
│  │              Zustand Store (store.ts)               │      │
│  └────────────────────────┬──────────────────────────┘      │
│                           │                                  │
│  ┌────────────────────────┴──────────────────────────┐      │
│  │           WebSocket Client (ws-client.ts)          │      │
│  └────────────────────────┬──────────────────────────┘      │
└───────────────────────────┼──────────────────────────────────┘
                            │ WS + HTTP
┌───────────────────────────┼──────────────────────────────────┐
│                     SERVER (port 4800)                        │
│  Express 5 + ws 8 + Chokidar 4                              │
│                                                              │
│  ┌──────────┐  ┌──────────────┐  ┌────────────────┐        │
│  │ CLI Chat │  │Agent Processes│  │Workflow Engine │        │
│  │ (cli.ts) │  │(agent-proc.ts│  │(engine/*.ts)   │        │
│  └────┬─────┘  └──────┬───────┘  └───────┬────────┘        │
│       │               │                   │                  │
│  ┌────┴───────────────┴───────────────────┴──────────┐      │
│  │         Claude Agent SDK (query function)          │      │
│  │         + MCP Tools (mcp-tools.ts)                 │      │
│  └───────────────────────────────────────────────────┘      │
└──────────────────────────────────────────────────────────────┘
```

## Data Flow

1. **User types in Chat** → `POST /api/cli/send` → `cli.ts:sendMessage()` → SDK `query()` → streams events back via WebSocket
2. **Agent launched** → `agent-process.ts:launchAgent()` → SDK `query()` with `agent: agentType` → streams to agent tab via WS
3. **Workflow executed** → `workflow-orchestrator.ts` → resolves variables → launches agent steps via `agent-bridge.ts`
4. **File watcher** → `watcher.ts` with Chokidar → detects agent `.md` changes → updates state → broadcasts

## Key Files

### Server (`server/src/`)
| File | Purpose |
|------|---------|
| `cli.ts` | Main chat — dispatches to agents or handles directly |
| `agent-process.ts` | Manages individual agent SDK sessions |
| `mcp-tools.ts` | 19 MCP tools accessible by agents and chat |
| `routes.ts` | REST API endpoints |
| `ws.ts` | WebSocket server + broadcast |
| `state.ts` | In-memory project state (agents, connections) |
| `watcher.ts` | File system watching for agent changes |
| `engine/` | Workflow engine (orchestrator, runner, executor, variables) |

### Client (`client/src/`)
| File | Purpose |
|------|---------|
| `store.ts` | Zustand store — all app state |
| `ws-client.ts` | WebSocket client — handles all event types |
| `components/ChatPanel.tsx` | Main CLI chat with images, @files, checkpoints |
| `components/GitPanel.tsx` | Git tab (status, branches, history, PRs) |
| `components/MainPanel.tsx` | Tab router — all tabs and agent processes |
| `components/WorkflowPanel.tsx` | Workflow list, editor, execution |
| `components/ReportPanel.tsx` | Floor cards, agent health, project status |
| `pixi/` | Pixi.js scene, sprites, building rendering |

### Shared (`shared/src/`)
| File | Purpose |
|------|---------|
| `types.ts` | Agent, ActivityEvent, WSEvent types |
| `workflow-types.ts` | WorkflowDef, StepDef, FileOverride types |
| `constants.ts` | SERVER_PORT, shared constants |
