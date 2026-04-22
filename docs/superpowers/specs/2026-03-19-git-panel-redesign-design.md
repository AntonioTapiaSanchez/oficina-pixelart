# Git Panel Redesign — Design Spec

## Overview

Redesign the Git panel in oficina-pixelart to provide a GitHub Desktop-like experience with selective staging, inline conflict resolution, full PR/Issue management, and deep ChatPanel integration — all without leaving the platform.

## Decisions

| Decision | Choice |
|---|---|
| Selective staging | Per file + per hunk |
| PR comments | Inline quick comments + ChatPanel for AI analysis |
| Discard changes | Per file with `+`/`-` buttons (VS Code style) |
| Conflict resolution | Quick buttons + AI with human approval |
| PR actions | All (merge, review, copilot, comment, create, assign, reviewers) |
| New sections | Issues |
| Staging layout | Expandable inline with hunks |
| Tab organization | Two rows: local (top), GitHub (bottom) |
| Backend | Hybrid: `execSync` for local git, GitHub REST API for remote |
| Authentication | OAuth Device Flow (GitHub Desktop style) with multi-account per project |

## Architecture

### Backend Layers

**Git Local (execSync):**
Operations on the local filesystem, fast, no network:
- `git status --porcelain` — file status
- `git add <file>` / `git reset HEAD <file>` — stage/unstage per file
- `git apply --cached` with generated patches — stage/unstage per hunk
- `git checkout -- <file>` — discard changes per file
- `git diff` / `git diff --cached` — working tree and staging area diffs
- `git commit`, `git branch`, `git checkout`, `git merge`, `git stash` — unchanged
- `git log`, `git diff-tree` — history and commit diffs

**GitHub REST API (replaces `gh` CLI):**
New module `server/src/github-api.ts`:

```
github-api.ts
├── getRepoInfo()          ← detects owner/repo from remote
├── listPullRequests()
├── getPullRequest()
├── createPullRequest()
├── mergePullRequest()
├── updatePullRequest()
├── listPRComments()
├── addPRComment()
├── createReview()
├── listIssues()
├── getIssue()
├── createIssue()
├── addIssueComment()
├── updatePRBranch()
├── requestCopilotReview()
└── getAuthenticatedUser()
```

**ChatPanel + GitHub MCP Plugin (intelligent agent actions):**
The agent in chat uses the GitHub MCP plugin for:
- Commenting PRs with code analysis context
- Proposing conflict resolutions (with human approval)
- Deep PR/issue analysis
- Any write action requested conversationally

## Authentication

### OAuth Device Flow (primary)

The app ships with a bundled `GITHUB_CLIENT_ID` from a registered GitHub OAuth App (created by the oficina-pixelart project). Users do NOT need to register their own OAuth App — the flow works out-of-the-box like GitHub Desktop.

1. `POST /api/github/auth/start` → server calls `https://github.com/login/device/code` with the bundled client_id, returns `user_code` + `verification_uri`
2. Client opens `verification_uri` in the browser and displays `user_code`
3. Client polls `POST /api/github/auth/poll` → server polls `https://github.com/login/oauth/access_token` with `device_code` until user confirms in browser
4. Token received, user resolved via GitHub `/user` endpoint
5. Token stored encrypted (see Token Security below)

Required OAuth App scopes: `repo`, `read:org`, `read:user`

### Fallbacks (no OAuth App or offline)

1. `GITHUB_TOKEN` env var
2. `gh auth token` (if gh CLI installed)
3. Manual token input (paste PAT)

### Token Security

Tokens are encrypted at rest using **AES-256-GCM**:
- Encryption key derived from a machine-specific secret via `node:crypto.randomBytes(32)`, stored in `~/.oficina-pixelart/.keyfile` with `0600` permissions
- On first run, if `.keyfile` does not exist, it is generated automatically
- The `github-accounts.json` file contains only encrypted token blobs — never plaintext
- Tokens are decrypted in-memory only when needed for API calls

### Multi-Account Per Project

```
~/.oficina-pixelart/github-accounts.json    ← global accounts (encrypted tokens)
[
  { "username": "danielsantiago", "label": "personal", "token": "aes256gcm:iv:ciphertext:tag", "avatarUrl": "..." },
  { "username": "daniel-work", "label": "trabajo", "token": "aes256gcm:iv:ciphertext:tag", "avatarUrl": "..." }
]

<project>/.claude/oficina/config.json       ← per-project association
{
  "githubAccount": "@danielsantiago"
}
```

Switching projects auto-switches GitHub account based on the project's config.

### UI

```
┌─────────────────────────────────────┐
│ 🔑 @danielsantiago (personal) [▾]  │
│   ├─ @daniel-work (trabajo)         │
│   ├─ Agregar cuenta                 │
│   └─ Gestionar cuentas              │
└─────────────────────────────────────┘
```

## Tab Organization

Two rows of sub-tabs inside the Git panel:

```
[Estado | Branches | Historial]     ← Git local
[PRs | Issues]                      ← GitHub remote
```

GitHub account indicator sits above the tabs.

## Tab: Estado — Selective Staging

### Layout

```
┌─────────────────────────────────────┐
│  🌿 main                  REFRESH   │
├─────────────────────────────────────┤
│  STAGED (2)                    ↓ all│
│  ┌─ + app.ts              [-] [✕]  │
│  └─ + utils.ts             [-] [✕]  │
├─────────────────────────────────────┤
│  CHANGES (3)               ↑ all    │
│  ┌─ ~ routes.ts      [+] [✕]      │
│  │   ▼ (expanded, showing hunks)   │
│  │   @@ -12,6 +12,8 @@            │
│  │   context line                   │
│  │  +added line          [+ hunk]  │
│  │  -removed line                   │
│  │   @@ -30,4 +32,5 @@            │
│  │   context line          [+ hunk]│
│  ├─ + new-file.ts     [+] [✕]      │
│  └─ ? untracked.ts    [+] [✕]      │
├─────────────────────────────────────┤
│  ┌──────────────────────────────┐   │
│  │ Commit message...            │   │
│  └──────────────────────────────┘   │
│  [       COMMIT staged       ]      │
├─────────────────────────────────────┤
│  ⚠ CONFLICTS (1)                    │
│  └─ ⚡ merged-file.ts    [Resolve]  │
│     → Accept current                │
│     → Accept incoming               │
│     → Accept both                   │
│     → 🤖 Resolve with AI            │
└─────────────────────────────────────┘
```

### Interactions

| Action | Element | Result |
|---|---|---|
| `[+]` on file | Button next to file | `git add <file>` → moves to STAGED |
| `[-]` on staged file | Button next to file | `git reset HEAD <file>` → moves to CHANGES |
| `[✕]` on file | Button next to file | Confirmation → `git checkout -- <file>` for tracked files, `rm <file>` for untracked files |
| `↑ all` on CHANGES | Section header button | Stage all files |
| `↓ all` on STAGED | Section header button | Unstage all files |
| Click on file | File row | Expands inline showing diff with hunks |
| `[+ hunk]` on a hunk (CHANGES) | Button next to hunk header | Stage only that hunk via `git apply --cached` with generated patch |
| `[- hunk]` on a hunk (STAGED) | Button next to hunk header | Unstage only that hunk via `git apply --cached -R` with generated patch |
| COMMIT | Bottom button | `git commit -m "message"` with staged files only |

### Staging Per Hunk — Implementation

Staging a hunk:
1. `GET /api/git/diff-detail?file=routes.ts` → returns parsed hunks with indices from working tree
2. `POST /api/git/stage-hunk` `{file, hunkIndex}` → server extracts hunk, generates mini-patch, runs `git apply --cached`
3. Client refreshes state

Unstaging a hunk:
1. `GET /api/git/diff-detail?file=routes.ts&staged=true` → returns parsed hunks from staging area (`git diff --cached`)
2. `POST /api/git/unstage-hunk` `{file, hunkIndex}` → server extracts hunk, generates mini-patch, runs `git apply --cached -R` (reverse apply)
3. Client refreshes state

When expanding a staged file, hunks show `[- hunk]` buttons. When expanding an unstaged file, hunks show `[+ hunk]` buttons.

### Conflict Resolution

Only appears if files have conflicts (detected via `git status` porcelain codes: `UU`, `AA`, `DD`, `AU`, `UA`, `DU`, `UD`).

Quick resolution buttons:
- "Accept current" → `git checkout --ours <file> && git add <file>`
- "Accept incoming" → `git checkout --theirs <file> && git add <file>`
- "Accept both" → ours-first concatenation: current block first, then incoming block, for each conflict marker. Only offered when conflict markers are cleanly parseable. If the file has complex overlapping conflicts, this button is disabled and "Resolve with AI" is highlighted instead.

AI resolution:
1. User clicks "Resolve with AI"
2. Conflict sent to ChatPanel
3. Agent analyzes, **explains proposed resolution**
4. **Waits for human approval** before writing the fix
5. On approval, agent writes the resolved file and marks conflict resolved

## Tab: PRs

### Layout

```
┌─────────────────────────────────────┐
│  PULL REQUESTS (5)  [+ Crear] REFRESH│
│  [Abiertas] [Cerradas] [Todas]      │
├─────────────────────────────────────┤
│  ▼ #41 Add user panel   @maria      │
│  ┌──────────────────────────────────┤
│  │ DRAFT  PENDING  ✓ CI             │
│  │ feature/user-panel → main        │
│  ├──────────────────────────────────┤
│  │ ACCIONES                         │
│  │ [Aprobar] [Pedir cambios] [Merge▾]│
│  │ [Copilot review] [Actualizar branch]│
│  │ [Cerrar PR]                      │
│  ├──────────────────────────────────┤
│  │ ASIGNADOS                        │
│  │ @juan @maria           [+ Asignar]│
│  │                                   │
│  │ REVIEWERS                         │
│  │ @carlos ✓ @ana ✋      [+ Reviewer]│
│  ├──────────────────────────────────┤
│  │ DESCRIPCION                      │
│  │ Added user management panel...   │
│  ├──────────────────────────────────┤
│  │ REVIEWS (2)                      │
│  │ @carlos APPROVED                 │
│  │ @ana CHANGES_REQUESTED           │
│  ├──────────────────────────────────┤
│  │ COMENTARIOS (3)                  │
│  │ @carlos: Looks good              │
│  │   [Responder]                    │
│  │ @ana: Fix the validation         │
│  │   [Responder]                    │
│  │ ┌────────────────────────────┐   │
│  │ │ Write comment...           │   │
│  │ └────────────────────────────┘   │
│  │ [Comentar]                       │
│  ├──────────────────────────────────┤
│  │ ARCHIVOS (4)                     │
│  │  ~ src/auth.ts          +8 -2   │
│  │  + src/panel.tsx       +45      │
│  ├──────────────────────────────────┤
│  │ [🔍 Analizar con IA]            │
│  └──────────────────────────────────┘
└─────────────────────────────────────┘
```

### PR Actions

| Action | API | Confirmation |
|---|---|---|
| Approve | `POST /api/github/prs/:number/review` `{event: "APPROVE"}` | No |
| Request changes | Opens input for message → `{event: "REQUEST_CHANGES", body}` | No |
| Merge | Dropdown with squash/rebase/merge → `POST /api/github/prs/:number/merge` | Yes |
| Copilot review | `POST /api/github/prs/:number/copilot-review` — falls back to `gh` CLI (`gh pr review --request-copilot`) since no public REST API exists for this. If `gh` is not installed, button is hidden | No |
| Update branch | `POST /api/github/prs/:number/update-branch` | No |
| Close/Reopen | `PATCH /api/github/prs/:number` `{state}` | Yes |
| Comment | `POST /api/github/prs/:number/comments` `{body}` | No |
| Reply to comment | `POST /api/github/prs/:number/comments` `{body, in_reply_to}` — uses issue comment API (general discussion); review comments (inline on code) are not supported in this version | No |
| Assign people | `PATCH /api/github/prs/:number` `{assignees: [...]}` | No |
| Assign me | Shortcut → adds authenticated user | One click |
| Request reviewer | `PATCH /api/github/prs/:number` `{reviewers: [...]}` | No |
| Analyze with AI | Sends PR to ChatPanel → agent analyzes with MCP plugin | N/A |

### Create PR

```
┌─────────────────────────────────────┐
│  CREAR PULL REQUEST                 │
│  Branch: feature/my-branch          │
│  Base:   [main ▾]                   │
│  ┌────────────────────────────────┐ │
│  │ PR title...                    │ │
│  └────────────────────────────────┘ │
│  ┌────────────────────────────────┐ │
│  │ Description...                 │ │
│  └────────────────────────────────┘ │
│  ☐ Draft                           │
│  [Crear] [Cancelar]                │
└─────────────────────────────────────┘
```

## Tab: Issues

```
┌─────────────────────────────────────┐
│  ISSUES (12)        [+ Crear] REFRESH│
│  [Abiertas] [Cerradas] [Todas]      │
├─────────────────────────────────────┤
│  ▼ #15 Add dark mode         @maria │
│  ┌──────────────────────────────────┤
│  │ 🏷 enhancement  🏷 frontend       │
│  │                                   │
│  │ ASIGNADOS                         │
│  │ @maria @carlos        [+ Asignar] │
│  │                                   │
│  │ DESCRIPCION                       │
│  │ We need a dark mode toggle in...  │
│  ├──────────────────────────────────┤
│  │ COMENTARIOS (2)                   │
│  │ @carlos: I can take the CSS part  │
│  │   [Responder]                     │
│  │ @maria: Great, I'll do the toggle │
│  │   [Responder]                     │
│  │ ┌────────────────────────────┐    │
│  │ │ Write comment...           │    │
│  │ └────────────────────────────┘    │
│  │ [Comentar]                        │
│  ├──────────────────────────────────┤
│  │ [Cerrar issue] [🔍 Analizar con IA]│
│  └──────────────────────────────────┘
└─────────────────────────────────────┘
```

### Create Issue

```
┌─────────────────────────────────────┐
│  CREAR ISSUE                        │
│  ┌────────────────────────────────┐ │
│  │ Title...                       │ │
│  └────────────────────────────────┘ │
│  ┌────────────────────────────────┐ │
│  │ Description...                 │ │
│  └────────────────────────────────┘ │
│  Labels: [bug ✕] [+ label]         │
│  Assign: [@maria ✕] [+ person]     │
│  [Crear] [Cancelar]                │
└─────────────────────────────────────┘
```

### Issue Actions

| Action | API |
|---|---|
| List issues | `GET /api/github/issues?state=open` |
| View issue | `GET /api/github/issues/:number` |
| Create issue | `POST /api/github/issues` `{title, body, labels, assignees}` |
| Comment | `POST /api/github/issues/:number/comments` `{body}` |
| Close/Reopen | `PATCH /api/github/issues/:number` `{state}` |
| Assign | `PATCH /api/github/issues/:number` `{assignees}` |
| Analyze with AI | Sends issue to ChatPanel → agent analyzes |

## ChatPanel ↔ Git Integration

### Agent Actions via MCP Plugin

| User says in chat... | Agent uses... |
|---|---|
| "Analyze PR #42" | Reads PR with plugin → shows analysis in chat |
| "Comment the PR explaining the adjustments" | `add_issue_comment` → posts the comment |
| "Approve PR #42" | `pull_request_review_write` with APPROVE |
| "Request changes on the PR with this feedback" | `pull_request_review_write` with REQUEST_CHANGES |
| "Create an issue for this bug" | `issue_write` with create method |
| "Reply to @carlos's comment" | `add_issue_comment` → replies |
| "Resolve the conflict in auth.ts" | Reads conflict, proposes solution, **waits for approval**, applies |

### Approval Flow for Write Actions

```
User: "Comment the PR saying the auth needs fixing"

Agent: I'll post this comment on PR #42:
       ────────────────────────────
       "The auth flow has a problem with token validation.
        Expiration verification needs to be added before
        refreshing the session."
       ────────────────────────────
       Confirm?

User: Yes

Agent: ✓ Comment posted on PR #42
```

Read-only actions (analyze, list, read) do not ask for confirmation.
Write actions (comment, approve, merge, create issue, resolve conflict) always show what they will do and wait for confirmation.

### Auto-Refresh

When the agent executes an action via MCP, the server emits a WebSocket event:

```typescript
broadcast({ type: "github:updated", resource: "pr", number: 42 });
```

The Git panel listens for this event and refreshes the affected section automatically.

## New Server Endpoints Summary

### GitHub Auth
- `POST /api/github/auth/start` — initiate OAuth Device Flow
- `POST /api/github/auth/poll` — poll for token
- `GET /api/github/auth/user` — get authenticated user
- `POST /api/github/auth/logout` — clear token
- `GET /api/github/accounts` — list saved accounts
- `POST /api/github/accounts/switch` — switch account for current project

### GitHub PRs
- `GET /api/github/prs` — list PRs (replaces `/api/git/prs`)
- `GET /api/github/prs/:number` — get PR detail (replaces `/api/git/prs/:number`)
- `POST /api/github/prs` — create PR
- `PATCH /api/github/prs/:number` — update PR (state, title, body, assignees, reviewers, draft)
- `POST /api/github/prs/:number/merge` — merge PR
- `POST /api/github/prs/:number/review` — create review (approve, request changes, comment)
- `POST /api/github/prs/:number/copilot-review` — request Copilot review (gh CLI fallback)
- `POST /api/github/prs/:number/update-branch` — update PR branch
- `GET /api/github/prs/:number/comments` — list PR comments
- `POST /api/github/prs/:number/comments` — add comment
- `POST /api/github/prs/:number/comments` — add comment (also handles replies via `in_reply_to`)

### GitHub Issues
- `GET /api/github/issues` — list issues
- `GET /api/github/issues/:number` — get issue detail
- `POST /api/github/issues` — create issue
- `PATCH /api/github/issues/:number` — update issue (state, assignees, labels)
- `POST /api/github/issues/:number/comments` — add comment

### GitHub Misc
- `GET /api/github/collaborators` — list repo collaborators (for assignee/reviewer dropdowns)
- `GET /api/github/labels` — list repo labels (for issue creation)

### Git Local (new/modified)
- `GET /api/git/status` — enhanced: returns `{branch, staged: [...], unstaged: [...], untracked: [...], conflicts: [...]}` by parsing both columns of `git status --porcelain` (replaces separate `/staged` endpoint)
- `GET /api/git/diff-detail?file=X&staged=bool` — get parsed hunks with indices for a file (from working tree or staging area)
- `POST /api/git/stage-hunk` — stage a specific hunk
- `POST /api/git/unstage-hunk` — unstage a specific hunk (reverse apply)
- `POST /api/git/stage-file` — stage a specific file (`git add`)
- `POST /api/git/unstage-file` — unstage a specific file (`git reset HEAD`)
- `POST /api/git/discard-file` — discard changes for a specific file (`git checkout --` for tracked, `rm` for untracked)
- `GET /api/git/conflicts` — list files with merge conflicts (all UU/AA/DD/AU/UA/DU/UD statuses)
- `POST /api/git/resolve-conflict` — resolve conflict (ours/theirs/both/custom)

## Files to Create/Modify

### New Files
- `server/src/github-api.ts` — GitHub REST API client module
- `client/src/components/IssuesPanel.tsx` — Issues tab component
- `client/src/components/StagingPanel.tsx` — New staging UI (replaces status section in GitPanel)
- `client/src/components/ConflictResolver.tsx` — Conflict resolution UI
- `client/src/components/CreatePRForm.tsx` — PR creation form
- `client/src/components/CreateIssueForm.tsx` — Issue creation form
- `client/src/components/GitHubAuth.tsx` — Auth UI (login, account switcher)

### Modified Files
- `server/src/routes.ts` — add new GitHub API routes, modify git local routes
- `client/src/components/GitPanel.tsx` — two-row tabs, auth header, new tab routing
- `client/src/components/PullRequests.tsx` — add actions (merge, review, assign, comment inline)
- `client/src/components/CommitHistory.tsx` — minor: use new diff-detail endpoint
- `client/src/components/BranchManager.tsx` — unchanged
- `server/src/mcp-tools.ts` — update MCP tools to use github-api.ts instead of gh CLI
- `client/src/ws-client.ts` — handle `github:updated` events for auto-refresh
- `client/src/store.ts` — add git/GitHub state to Zustand store

## Project Routing

All GitHub API routes receive the project context from `getState()` which returns the currently active project. This is consistent with all existing routes in the codebase. The `github-api.ts` module receives `projectPath` as a parameter and derives `owner/repo` from `git remote get-url origin` at that path. If multi-project becomes active simultaneously in the future, routes should accept an optional `projectPath` query param, but for now `getState()` is sufficient.

## Pagination

All list endpoints (PRs, issues, comments) support pagination:
- Query params: `page` (default 1), `per_page` (default 30, max 100)
- Response includes: `{ items: [...], pagination: { page, per_page, has_next } }`
- `has_next` is determined by checking if GitHub's `Link` header contains `rel="next"`
- Client shows a "Cargar mas" button at the bottom of lists when `has_next` is true
- Initial load fetches first page only for fast rendering

## Rate Limiting

The `github-api.ts` module handles GitHub API rate limits:
- Every response checks `X-RateLimit-Remaining` header
- When remaining < 100: server logs a warning
- When remaining < 10: server includes `rateLimitWarning: true` in API responses, client shows a subtle warning banner ("GitHub API rate limit bajo — algunas acciones pueden fallar")
- On 403 with `X-RateLimit-Reset`: server returns `{ error: "rate_limit", resetsAt: <timestamp> }`, client shows countdown to reset
- No automatic retry — user decides when to retry

## Loading States & Error Handling

All GitHub write actions in the UI follow this pattern:
1. Button shows loading indicator ("..." or spinner) while request is in-flight
2. On success: action button returns to normal, affected section auto-refreshes
3. On error: inline error message below the action area with the error text, auto-dismisses after 8 seconds
4. No optimistic updates — wait for server confirmation to avoid inconsistent state

## Zustand Store Integration

Git/GitHub state moves to the Zustand store to enable cross-component reactivity:

```typescript
interface GitStore {
  // GitHub auth
  githubUser: GitHubUser | null;
  githubAccounts: GitHubAccount[];

  // Enables ChatPanel to know what PR/issue is being viewed
  selectedPR: number | null;
  selectedIssue: number | null;

  // GitHub refresh triggers (incremented to trigger re-fetch)
  prRefreshTrigger: number;
  issueRefreshTrigger: number;
}
```

This enables:
- ChatPanel can read `selectedPR` to know context when user says "analyze this PR"
- WebSocket `github:updated` events increment refresh triggers, causing list components to re-fetch
- Auth state is shared across all components (account switcher, PR actions, issue actions)

Component-local state (expanded rows, loading flags, form inputs) stays in `useState` — only shared state moves to Zustand.

## MCP Tools Migration

The existing MCP tools in `mcp-tools.ts` (`listPullRequests`, `getPullRequest`, `getPullRequestDiff`, `createPullRequest`, `getGitStatus`, `getGitLog`, `gitCreateBranch`, `gitCheckout`, `searchCode`, `getFileTree`) are updated to use `github-api.ts` for GitHub operations instead of `execSync("gh ...")`.

Migration strategy:
- The `github-api.ts` module is the single source of truth for GitHub API calls
- MCP tools call `github-api.ts` functions directly (same module the routes use)
- If no GitHub token is available, MCP tools fall back to `gh` CLI for backward compatibility
- Local git MCP tools (`getGitStatus`, `getGitLog`, etc.) remain unchanged — they use `execSync` for local operations

## "Analizar con IA" Flow

When user clicks "Analizar con IA" on a PR or Issue:

1. The `selectedPR` or `selectedIssue` is set in the Zustand store
2. A pre-formatted message is injected into the ChatPanel: `"Analiza el PR #42: {title}"` (or `"Analiza el issue #15: {title}"`)
3. The ChatPanel switches to active/focused state
4. The agent uses the GitHub MCP plugin tools to read the PR/issue data (not pre-fetched — the agent fetches it fresh for the most up-to-date state)
5. Agent presents analysis in chat
6. User can then direct the agent to take actions ("comenta explicando los ajustes", "aprueba", etc.)
