# Claude Agent SDK — Features

All features from `@anthropic-ai/claude-agent-sdk` and their status in Oficina.

## Active Features

### query()
The core function. Creates a streaming conversation with Claude that can use tools.
- **CLI chat**: `cli.ts` — one long-lived session per project
- **Agents**: `agent-process.ts` — one session per agent launch, supports follow-ups via `resume`

### Hooks (PreToolUse / PostToolUse)
Intercept every tool call before and after execution.
- **PreToolUse**: Broadcasts `cli:hook_pre_tool` / `agent-tab:hook_pre_tool` with tool name + input
- **PostToolUse**: Broadcasts `cli:hook_post_tool` / `agent-tab:hook_post_tool` with output
- Currently all hooks return `{ continue: true }` (allow everything)
- **Future**: UI can show "Claude is about to edit X" with cancel button

### agentProgressSummaries
Periodic AI-generated summaries of what a subagent is doing (~30s intervals).
- Enabled with `agentProgressSummaries: true` on both CLI and agents
- Arrives as `task_progress` events with `summary` field
- Shows in the building as agent status descriptions

### outputFormat: json_schema
Force structured JSON responses from agents.
- Available via `launchAgent({ outputFormat: { type: "json_schema", schema: {...} } })`
- Useful for workflow steps that feed data to subsequent steps
- Not used by default — activated per-agent when needed

### forkSession
Bifurcate a conversation to explore alternatives without losing state.
- `POST /api/cli/fork` → creates a new session from the current CLI session
- `POST /api/agents/:id/fork` → forks an agent session
- Uses SDK's `forkSession(sessionId, { dir })` function

### onElicitation
Handle MCP server requests for user input (forms, auth URLs, etc.).
- When a MCP tool needs user input, broadcasts `cli:elicitation` / `agent-tab:elicitation`
- Currently auto-accepts all requests
- **Future**: UI can render interactive forms from the schema

### Plugins
Load local plugins that extend Claude Code's capabilities.
- Configured via `plugins: [{ type: 'local', path: './my-plugin' }]`
- Currently empty array — ready for project-specific plugins

### enableFileCheckpointing + rewindFiles()
Track file changes during session, rewind to any user message.
- Enabled on both CLI and agents
- CLI: `POST /api/cli/rewind` with `userMessageId`
- Agents: `POST /api/agents/:id/rewind`
- Frontend shows "Volver aqui" buttons at each checkpoint

### Other Active Options

| Option | Value | Purpose |
|--------|-------|---------|
| `thinking` | `{ type: "adaptive" }` | Claude decides when/how much to think |
| `effort` | `"high"` | Deep reasoning for all queries |
| `includePartialMessages` | `true` | Real-time token streaming |
| `promptSuggestions` | `true` | Suggested follow-up prompts |
| `fallbackModel` | `"claude-sonnet-4-6"` | Fallback when primary unavailable |
| `maxTurns` | `50` (agents only) | Prevent infinite loops |
| `maxBudgetUsd` | `5.0` (agents only) | Cost limit per agent |
| `permissionMode` | `"bypassPermissions"` | No permission popups |
| `settingSources` | `["project"]` | Load project CLAUDE.md |

## Not Yet Used

| Feature | What it does | When to enable |
|---------|-------------|----------------|
| `sandbox` | Isolate command execution | When running untrusted code |
| `maxBudgetUsd` on CLI | Cost limit for chat | If needed for cost control |
| `toolConfig.askUserQuestion.previewFormat: 'html'` | HTML previews in chat | When building rich UI responses |
| `agents` (programmatic) | Define agents from code, not files | For dynamic/temporary agents |
| `resumeSessionAt` | Resume from a specific message ID | For selective replay |
| `betas` | Enable 1M context window | For large codebase analysis |
