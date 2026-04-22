# API Endpoints

Server runs on `localhost:4800`. All endpoints return JSON.

## Project Connection

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/connect` | Connect to a project directory |
| GET | `/api/projects` | List discovered projects |
| GET | `/api/projects/summary` | Project summaries with agent counts |
| GET | `/api/files` | List project files (for @-picker) |

## CLI Chat

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/cli/start` | Initialize CLI for current project |
| POST | `/api/cli/send` | Send message (supports `images: string[]`) |
| POST | `/api/cli/stop` | Stop CLI session |
| GET | `/api/cli/status` | Check if CLI is running |
| POST | `/api/cli/rewind` | Rewind files to checkpoint (`userMessageId`) |
| POST | `/api/cli/fork` | Fork current session for exploration |
| POST | `/api/cli/resume` | Resume a previous session (`sessionId`) |
| POST | `/api/cli/model` | Change model mid-conversation |
| POST | `/api/cli/upload-image` | Upload image for chat (multipart) |
| GET | `/api/sdk/models` | List available models |
| GET | `/api/sessions` | List saved sessions |

## Agent Processes

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/agents/launch` | Launch agent (`agentType`, `prompt`) |
| POST | `/api/agents/:id/send` | Send follow-up message |
| POST | `/api/agents/:id/stop` | Stop agent |
| GET | `/api/agents/:id/status` | Get agent session status |
| POST | `/api/agents/:id/rewind` | Rewind agent files |
| POST | `/api/agents/:id/fork` | Fork agent session |
| POST | `/api/agents/:id/model` | Change agent model |
| POST | `/api/agents/:id/stop-task/:taskId` | Stop specific task |
| GET | `/api/agents/:id/models` | Available models for agent |
| POST | `/api/permit` | Respond to permission request |
| POST | `/api/permit-all` | Allow all permissions for session |

## Git

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/git/status` | Branch + changed files |
| GET | `/api/git/log` | Commit history (`?limit=30`) |
| GET | `/api/git/diff/:hash` | Commit diff (parsed into files/hunks) |
| GET | `/api/git/branches` | List branches |
| POST | `/api/git/branch` | Create/delete/checkout branch |
| POST | `/api/git/commit` | Create commit |
| POST | `/api/git/revert` | Discard all changes |
| POST | `/api/git/stash` | Push/pop stash |

## Pull Requests

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/git/prs` | List PRs (`?state=open&limit=20`) |
| GET | `/api/git/prs/:number` | PR detail (body, reviews, files) |
| GET | `/api/git/prs/:number/diff` | PR diff (parsed) |

## Workflows

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/workflows` | List workflows (`?content=true`) |
| POST | `/api/workflows/save` | Save workflow YAML |
| GET | `/api/workflows/file/:filename` | Read workflow file |
| DELETE | `/api/workflows/file/:filename` | Delete workflow |
| POST | `/api/workflows/run` | Execute a workflow |
| POST | `/api/workflows/:id/gate` | Approve/reject gate step |
| POST | `/api/workflows/:id/data` | Submit data for data step |

## Memory

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/memory` | List memory files |
| GET | `/api/memory/pending` | Get pending learning proposals |
| POST | `/api/memory/approve` | Approve a learning |
| POST | `/api/memory/reject` | Reject a learning |

## Office Status

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/office/health` | Project health (floors, agents, stats) |
| GET | `/api/office/report/:agentId` | Individual agent report |
