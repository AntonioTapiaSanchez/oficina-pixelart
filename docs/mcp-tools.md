# MCP Tools

All 19 tools available to agents and the CLI chat via the in-process MCP server.

## Office Awareness

| Tool | Description | Params |
|------|-------------|--------|
| `getOfficeAgents` | List all agents and their state (idle/working/done/failed) | — |
| `getActiveSessions` | List active agent sessions with status, prompt, timing | — |
| `getProjectInfo` | Project name, path, agent count | — |
| `notifyUser` | Send notification to the frontend UI | `message: string` |

## Memory

| Tool | Description | Params |
|------|-------------|--------|
| `getProjectMemory` | Read all project memory files | — |
| `proposeMemory` | Propose knowledge for review queue | `category: project\|decisions\|preferences\|agent`, `content: string` |

## Workflows

| Tool | Description | Params |
|------|-------------|--------|
| `listWorkflows` | List all workflows (name, description, steps) | — |
| `getWorkflow` | Read full YAML of a workflow | `filename: string` |
| `createWorkflow` | Create/update a workflow YAML file | `filename: string`, `content: string` |

## Pull Requests

| Tool | Description | Params |
|------|-------------|--------|
| `listPullRequests` | List PRs with reviews, CI, stats | `state: open\|closed\|all`, `limit: number` |
| `getPullRequest` | Full PR detail: body, reviews, comments, files, CI | `number: number` |
| `getPullRequestDiff` | PR diff (full or filtered by file) | `number: number`, `file?: string` |

## Git Operations

| Tool | Description | Params |
|------|-------------|--------|
| `getGitStatus` | Current branch + uncommitted files | — |
| `getGitLog` | Recent commit history | `limit: number`, `file?: string` |
| `gitCreateBranch` | Create branch + optional checkout | `name: string`, `checkout: boolean` |
| `gitCheckout` | Switch to existing branch | `branch: string` |
| `createPullRequest` | Push + create PR on GitHub | `title: string`, `body?: string`, `base?: string`, `draft?: boolean` |

## Code Search

| Tool | Description | Params |
|------|-------------|--------|
| `searchCode` | Search patterns in codebase (ripgrep) | `pattern: string`, `fileGlob?: string`, `maxResults: number` |
| `getFileTree` | Project file/directory structure | `path?: string`, `depth: number` |
