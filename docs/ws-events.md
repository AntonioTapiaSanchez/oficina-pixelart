# WebSocket Events

All real-time events between server and client via `ws-client.ts`.

## CLI Chat Events

| Event | Direction | Description |
|-------|-----------|-------------|
| `cli:init` | S→C | Session started, includes `sessionId`, `model` |
| `cli:assistant` | S→C | Streaming text chunk from Claude |
| `cli:tool_use` | S→C | Tool being used: `toolName`, `filePath`, `oldString`/`newString` for Edit |
| `cli:tool_result` | S→C | Tool output (appended to last tool message) |
| `cli:result` | S→C | Turn complete: `result`, `duration`, `cost`, `isError` |
| `cli:error` | S→C | Error message |
| `cli:task_started` | S→C | Subtask started: `taskId`, `description` |
| `cli:task_progress` | S→C | Task progress: `taskId`, `lastTool`, `summary` |
| `cli:task_done` | S→C | Task completed/failed: `taskId`, `status` |
| `cli:compact` | S→C | Context was compacted |
| `cli:hook_event` | S→C | Hook lifecycle: `hook_started`, `hook_progress`, `hook_response` |
| `cli:hook_pre_tool` | S→C | PreToolUse hook: `toolName`, `toolInput` |
| `cli:hook_post_tool` | S→C | PostToolUse hook: `toolName`, `output` |
| `cli:files_persisted` | S→C | File checkpoint created: `userMessageId` |
| `cli:prompt_suggestion` | S→C | Suggested follow-up prompts |
| `cli:tool_summary` | S→C | Tool use summary |
| `cli:permission_request` | S→C | Permission needed: `requestId`, `toolName`, `input` |
| `cli:permission_timeout` | S→C | Permission timed out |
| `cli:elicitation` | S→C | MCP server requests user input |
| `cli:models_available` | S→C | List of available models |
| `cli:model_changed` | S→C | Model was switched |

## Agent Tab Events

Same pattern as CLI but prefixed with `agent-tab:` and include `agentId`:

| Event | Description |
|-------|-------------|
| `agent-tab:launched` | Agent process started |
| `agent-tab:init` | SDK session initialized |
| `agent-tab:assistant` | Streaming text |
| `agent-tab:tool_use` | Tool being used (with diff data for Edit) |
| `agent-tab:tool_result` | Tool output |
| `agent-tab:result` | Turn complete (`waitingInput: true` keeps session alive) |
| `agent-tab:exit` | Agent process exited |
| `agent-tab:task_started/progress/done` | Subtask lifecycle |
| `agent-tab:compact` | Context compacted |
| `agent-tab:hook_event` | Hook lifecycle |
| `agent-tab:hook_pre_tool` | PreToolUse hook fired |
| `agent-tab:hook_post_tool` | PostToolUse hook fired |
| `agent-tab:files_persisted` | File checkpoint |
| `agent-tab:prompt_suggestion` | Suggested prompts |
| `agent-tab:rate_limit` | Rate limited, `retryAfter` ms |
| `agent-tab:elicitation` | MCP input request |
| `agent-tab:models_available` | Available models |
| `agent-tab:model_changed` | Model switched |
| `agent-tab:user_message` | User sent follow-up |

## Global Events

| Event | Description |
|-------|-------------|
| `agent:state-change` | Agent visual state changed (idle/working/done/failed) |
| `activity` | Activity feed event (tool use, notifications) |

## Workflow Events

| Event | Description |
|-------|-------------|
| `workflow:started` | Workflow execution began |
| `workflow:step-started` | Step began executing |
| `workflow:step-completed` | Step finished |
| `workflow:step-failed` | Step errored |
| `workflow:step-data` | DataNode provided output |
| `workflow:gate-waiting` | Gate waiting for approval |
| `workflow:completed` | Workflow finished |
| `workflow:failed` | Workflow errored |

## Memory Events

| Event | Description |
|-------|-------------|
| `memory:learning-ready` | New learning proposals available |
| `memory:updated` | Memory files changed |
