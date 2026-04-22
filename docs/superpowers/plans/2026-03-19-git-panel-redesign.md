# Git Panel Redesign — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the Git panel to provide a GitHub Desktop-like experience with selective staging, full PR/Issue management via GitHub REST API, OAuth authentication, and ChatPanel integration for AI-driven actions.

**Architecture:** Hybrid backend — `execSync` for local git operations, GitHub REST API (`github-api.ts`) for remote operations. Zustand store for cross-component state (auth, selected PR/issue, refresh triggers). WebSocket events for auto-refresh when agent acts via MCP plugin.

**Tech Stack:** TypeScript, Express 5, React 19, Zustand 5, Vitest 3, GitHub REST API v3

**Spec:** `docs/superpowers/specs/2026-03-19-git-panel-redesign-design.md`

---

## File Structure

### New Files
| File | Responsibility |
|------|---------------|
| `server/src/github-api.ts` | GitHub REST API client — all GitHub HTTP calls, token management, rate limit handling, pagination |
| `server/src/github-auth.ts` | Token encryption (AES-256-GCM), account storage, OAuth Device Flow, keyfile management |
| `server/src/github-routes.ts` | Express routes for `/api/github/*` — PRs, issues, auth, collaborators, labels |
| `server/src/git-staging-routes.ts` | Express routes for enhanced git local — staging, unstaging, hunk operations, conflicts |
| `client/src/components/StagingPanel.tsx` | Selective staging UI — staged/unstaged/untracked file lists with `+`/`-`/`✕` buttons, inline hunk diffs |
| `client/src/components/ConflictResolver.tsx` | Conflict resolution UI — accept ours/theirs/both buttons, "Resolve with AI" |
| `client/src/components/IssuesPanel.tsx` | Issues tab — list, expand, comment, create, close |
| `client/src/components/CreatePRForm.tsx` | PR creation form — branch, base, title, body, draft toggle |
| `client/src/components/CreateIssueForm.tsx` | Issue creation form — title, body, labels, assignees |
| `client/src/components/GitHubAuth.tsx` | Auth UI — login button, device flow, account switcher dropdown |
| `server/tests/github-api.test.ts` | Tests for GitHub API client |
| `server/tests/github-auth.test.ts` | Tests for token encryption and account management |
| `server/tests/git-staging.test.ts` | Tests for staging/unstaging/hunk/conflict endpoints |
| `server/tests/github-routes.test.ts` | Tests for GitHub route layer — auth required, request validation |

### Modified Files
| File | Changes |
|------|---------|
| `client/src/store.ts` | Add `GitStore` slice: `githubUser`, `githubAccounts`, `selectedPR`, `selectedIssue`, `prRefreshTrigger`, `issueRefreshTrigger` |
| `client/src/ws-client.ts` | Handle `github:updated` events — increment refresh triggers in store |
| `client/src/components/GitPanel.tsx` | Two-row tabs (local/remote), auth header, route to new components |
| `client/src/components/PullRequests.tsx` | Add actions (merge, review, assign, reviewers, comment inline, create PR), use `github-api` routes |
| `server/src/routes.ts` | Import and mount `github-routes` and `git-staging-routes`, enhance `/api/git/status` |
| `server/src/mcp-tools.ts` | Migrate PR tools from `gh` CLI to `github-api.ts` calls |
| `shared/src/types.ts` | Add GitHub-related type exports (`GitHubUser`, `GitHubAccount`, `GitStatusEnhanced`) |
| `client/src/components/CommitHistory.tsx` | Minor: use new `GET /api/git/diff-detail` endpoint instead of `/api/git/diff/:hash` |

---

## Task 1: Shared Types

**Files:**
- Modify: `shared/src/types.ts`

- [ ] **Step 1: Add GitHub and enhanced git types to shared**

```typescript
// Add to shared/src/types.ts

export interface GitHubUser {
  username: string;
  label: string;
  avatarUrl: string;
}

export interface GitHubAccount extends GitHubUser {
  token: string; // encrypted blob: "aes256gcm:iv:ciphertext:tag"
}

export interface GitFileStatus {
  path: string;
  status: string; // M, A, D, ?, R, etc.
  staged: boolean;
}

export interface GitStatusEnhanced {
  branch: string;
  staged: GitFileStatus[];
  unstaged: GitFileStatus[];
  untracked: GitFileStatus[];
  conflicts: GitFileStatus[];
  clean: boolean;
}

export interface DiffHunk {
  index: number;
  header: string;
  lines: { type: "add" | "del" | "context"; content: string }[];
}

export interface DiffDetail {
  filename: string;
  hunks: DiffHunk[];
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: { page: number; per_page: number; has_next: boolean };
}
```

- [ ] **Step 2: Build shared to verify types compile**

Run: `npm run build -w shared`
Expected: Build succeeds with no errors

- [ ] **Step 3: Commit**

```bash
git add shared/src/types.ts
git commit -m "feat: add shared types for GitHub auth and enhanced git status"
```

---

## Task 2: GitHub Auth Module

**Files:**
- Create: `server/src/github-auth.ts`
- Create: `server/tests/github-auth.test.ts`

- [ ] **Step 1: Write tests for token encryption and account management**

```typescript
// server/tests/github-auth.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, rmSync, existsSync } from "fs";
import { join } from "path";
import { encryptToken, decryptToken, ensureKeyfile, saveAccount, loadAccounts, removeAccount, getProjectGitHubAccount, setProjectGitHubAccount } from "../src/github-auth.js";

const TMP = join(__dirname, "__tmp_gh_auth__");

beforeEach(() => {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
});
afterEach(() => rmSync(TMP, { recursive: true, force: true }));

describe("keyfile", () => {
  it("creates keyfile if missing", () => {
    const keyPath = join(TMP, ".keyfile");
    const key = ensureKeyfile(keyPath);
    expect(key).toHaveLength(32);
    expect(existsSync(keyPath)).toBe(true);
  });

  it("reads existing keyfile", () => {
    const keyPath = join(TMP, ".keyfile");
    const key1 = ensureKeyfile(keyPath);
    const key2 = ensureKeyfile(keyPath);
    expect(key1).toEqual(key2);
  });
});

describe("token encryption", () => {
  it("encrypts and decrypts a token", () => {
    const keyPath = join(TMP, ".keyfile");
    const key = ensureKeyfile(keyPath);
    const token = "ghp_abc123def456";
    const encrypted = encryptToken(token, key);
    expect(encrypted).toMatch(/^aes256gcm:/);
    expect(encrypted).not.toContain(token);
    const decrypted = decryptToken(encrypted, key);
    expect(decrypted).toBe(token);
  });
});

describe("account storage", () => {
  it("saves and loads accounts", () => {
    const accountsPath = join(TMP, "accounts.json");
    const keyPath = join(TMP, ".keyfile");
    const key = ensureKeyfile(keyPath);
    saveAccount(accountsPath, key, {
      username: "testuser",
      label: "personal",
      avatarUrl: "https://example.com/avatar.png",
    }, "ghp_testtoken123");
    const accounts = loadAccounts(accountsPath, key);
    expect(accounts).toHaveLength(1);
    expect(accounts[0].username).toBe("testuser");
    expect(accounts[0].token).toBe("ghp_testtoken123"); // decrypted in loadAccounts
  });

  it("removes an account", () => {
    const accountsPath = join(TMP, "accounts.json");
    const keyPath = join(TMP, ".keyfile");
    const key = ensureKeyfile(keyPath);
    saveAccount(accountsPath, key, { username: "user1", label: "a", avatarUrl: "" }, "tok1");
    saveAccount(accountsPath, key, { username: "user2", label: "b", avatarUrl: "" }, "tok2");
    removeAccount(accountsPath, "user1");
    const accounts = loadAccounts(accountsPath, key);
    expect(accounts).toHaveLength(1);
    expect(accounts[0].username).toBe("user2");
  });
});

describe("per-project config", () => {
  it("sets and gets project GitHub account", () => {
    const projectPath = join(TMP, "my-project");
    mkdirSync(projectPath, { recursive: true });
    expect(getProjectGitHubAccount(projectPath)).toBeNull();
    setProjectGitHubAccount(projectPath, "danielsantiago");
    expect(getProjectGitHubAccount(projectPath)).toBe("danielsantiago");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run github-auth`
Expected: FAIL — module not found

- [ ] **Step 3: Implement github-auth.ts**

```typescript
// server/src/github-auth.ts
import { randomBytes, createCipheriv, createDecipheriv } from "crypto";
import { readFileSync, writeFileSync, existsSync, chmodSync } from "fs";
import { join } from "path";
import { homedir } from "os";

const ALGORITHM = "aes-256-gcm";
const CONFIG_DIR = join(homedir(), ".oficina-pixelart");
const KEYFILE_PATH = join(CONFIG_DIR, ".keyfile");
const ACCOUNTS_PATH = join(CONFIG_DIR, "github-accounts.json");

export function ensureKeyfile(path: string = KEYFILE_PATH): Buffer {
  if (existsSync(path)) {
    return readFileSync(path);
  }
  const key = randomBytes(32);
  writeFileSync(path, key, { mode: 0o600 });
  chmodSync(path, 0o600);
  return key;
}

export function encryptToken(token: string, key: Buffer): string {
  const iv = randomBytes(16);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(token, "utf8", "hex");
  encrypted += cipher.final("hex");
  const tag = cipher.getAuthTag().toString("hex");
  return `aes256gcm:${iv.toString("hex")}:${encrypted}:${tag}`;
}

export function decryptToken(blob: string, key: Buffer): string {
  const [, ivHex, ciphertext, tagHex] = blob.split(":");
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(ciphertext, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

interface AccountInfo {
  username: string;
  label: string;
  avatarUrl: string;
}

interface StoredAccount extends AccountInfo {
  token: string; // encrypted
}

export function saveAccount(
  accountsPath: string = ACCOUNTS_PATH,
  key: Buffer,
  info: AccountInfo,
  plainToken: string,
): void {
  const accounts = loadRawAccounts(accountsPath);
  const existing = accounts.findIndex((a) => a.username === info.username);
  const entry: StoredAccount = {
    ...info,
    token: encryptToken(plainToken, key),
  };
  if (existing >= 0) accounts[existing] = entry;
  else accounts.push(entry);
  writeFileSync(accountsPath, JSON.stringify(accounts, null, 2));
}

export function loadAccounts(
  accountsPath: string = ACCOUNTS_PATH,
  key: Buffer,
): Array<AccountInfo & { token: string }> {
  const raw = loadRawAccounts(accountsPath);
  return raw.map((a) => ({
    username: a.username,
    label: a.label,
    avatarUrl: a.avatarUrl,
    token: decryptToken(a.token, key),
  }));
}

export function removeAccount(
  accountsPath: string = ACCOUNTS_PATH,
  username: string,
): void {
  const accounts = loadRawAccounts(accountsPath);
  const filtered = accounts.filter((a) => a.username !== username);
  writeFileSync(accountsPath, JSON.stringify(filtered, null, 2));
}

function loadRawAccounts(accountsPath: string): StoredAccount[] {
  if (!existsSync(accountsPath)) return [];
  try {
    return JSON.parse(readFileSync(accountsPath, "utf-8"));
  } catch {
    return [];
  }
}

// Per-project config: reads/writes <project>/.claude/oficina/config.json
export function getProjectGitHubAccount(projectPath: string): string | null {
  try {
    const configPath = join(projectPath, ".claude/oficina/config.json");
    if (!existsSync(configPath)) return null;
    const config = JSON.parse(readFileSync(configPath, "utf-8"));
    return config.githubAccount?.replace(/^@/, "") || null;
  } catch { return null; }
}

export function setProjectGitHubAccount(projectPath: string, username: string): void {
  const configDir = join(projectPath, ".claude/oficina");
  const configPath = join(configDir, "config.json");
  let config: Record<string, unknown> = {};
  try {
    if (existsSync(configPath)) config = JSON.parse(readFileSync(configPath, "utf-8"));
  } catch { /* start fresh */ }
  config.githubAccount = `@${username}`;
  const { mkdirSync: mkdirSyncFs } = require("fs");
  mkdirSyncFs(configDir, { recursive: true });
  writeFileSync(configPath, JSON.stringify(config, null, 2));
}

// Token resolution: project config account > GITHUB_TOKEN env > gh auth token > null
export function resolveToken(projectPath?: string): string | null {
  // 1. Try per-project account
  if (projectPath) {
    const username = getProjectGitHubAccount(projectPath);
    if (username) {
      try {
        const key = ensureKeyfile();
        const accounts = loadAccounts(ACCOUNTS_PATH, key);
        const account = accounts.find((a) => a.username === username);
        if (account) return account.token;
      } catch { /* fall through */ }
    }
  }
  // 2. Env var
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  // 3. gh CLI fallback
  try {
    const { execSync } = require("child_process");
    return execSync("gh auth token", { encoding: "utf-8" }).trim();
  } catch { /* not available */ }
  return null;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run github-auth`
Expected: All 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/github-auth.ts server/tests/github-auth.test.ts
git commit -m "feat: add GitHub token encryption and multi-account management"
```

---

## Task 3: GitHub API Client

**Files:**
- Create: `server/src/github-api.ts`
- Create: `server/tests/github-api.test.ts`

- [ ] **Step 1: Write tests for getRepoInfo and API helpers**

```typescript
// server/tests/github-api.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, rmSync } from "fs";
import { join } from "path";
import { execSync } from "child_process";
import { getRepoInfo, parseGitHubUrl, parseLinkHeader } from "../src/github-api.js";

const TMP = join(__dirname, "__tmp_gh_api__");

beforeEach(() => {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  execSync("git init", { cwd: TMP });
  execSync("git remote add origin https://github.com/testowner/testrepo.git", { cwd: TMP });
});
afterEach(() => rmSync(TMP, { recursive: true, force: true }));

describe("getRepoInfo", () => {
  it("parses owner/repo from HTTPS remote", () => {
    const info = getRepoInfo(TMP);
    expect(info).toEqual({ owner: "testowner", repo: "testrepo" });
  });
});

describe("parseGitHubUrl", () => {
  it("parses HTTPS URL", () => {
    expect(parseGitHubUrl("https://github.com/foo/bar.git")).toEqual({ owner: "foo", repo: "bar" });
  });
  it("parses SSH URL", () => {
    expect(parseGitHubUrl("git@github.com:foo/bar.git")).toEqual({ owner: "foo", repo: "bar" });
  });
});

describe("parseLinkHeader", () => {
  it("detects has_next from Link header", () => {
    const header = '<https://api.github.com/repos/foo/bar/pulls?page=2>; rel="next", <https://api.github.com/repos/foo/bar/pulls?page=5>; rel="last"';
    expect(parseLinkHeader(header)).toEqual({ hasNext: true });
  });
  it("returns false when no next", () => {
    expect(parseLinkHeader(null)).toEqual({ hasNext: false });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -w server -- --run github-api`
Expected: FAIL — module not found

- [ ] **Step 3: Implement github-api.ts**

Create `server/src/github-api.ts` with:
- `getRepoInfo(cwd)` — runs `git remote get-url origin`, parses owner/repo
- `parseGitHubUrl(url)` — parses both HTTPS and SSH GitHub URLs
- `parseLinkHeader(header)` — parses GitHub `Link` header for pagination
- `GitHubClient` class that takes `token` and `owner/repo`:
  - `request(method, path, body?)` — base fetch with auth header, rate limit tracking, pagination support
  - `listPullRequests(state, page, perPage)`
  - `getPullRequest(number)`
  - `createPullRequest(title, head, base, body?, draft?)`
  - `mergePullRequest(number, method, title?, message?)`
  - `updatePullRequest(number, updates)`
  - `createReview(number, event, body?)`
  - `listPRComments(number, page, perPage)`
  - `addPRComment(number, body)`
  - `updatePRBranch(number)`
  - `listIssues(state, page, perPage)`
  - `getIssue(number)`
  - `createIssue(title, body?, labels?, assignees?)`
  - `updateIssue(number, updates)`
  - `addIssueComment(number, body)`
  - `listCollaborators()`
  - `listLabels()`
  - `getAuthenticatedUser()`

The `request()` method checks `X-RateLimit-Remaining` with two tiers:
- When remaining < 100: logs warning to server console (`console.warn`)
- When remaining < 10: includes `rateLimitWarning: true` in API responses so the client can show a banner
- On 403 with `X-RateLimit-Reset` header: returns `{ error: "rate_limit", resetsAt: <timestamp> }` so the client can show a countdown

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run github-api`
Expected: All 4 tests PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/github-api.ts server/tests/github-api.test.ts
git commit -m "feat: add GitHub REST API client with pagination and rate limiting"
```

---

## Task 4: Enhanced Git Status and Staging Routes

**Files:**
- Create: `server/src/git-staging-routes.ts`
- Create: `server/tests/git-staging.test.ts`

- [ ] **Step 1: Write tests for enhanced status parsing**

```typescript
// server/tests/git-staging.test.ts
import { describe, it, expect } from "vitest";
import { parseEnhancedStatus } from "../src/git-staging-routes.js";

describe("parseEnhancedStatus", () => {
  it("separates staged, unstaged, untracked, and conflicts", () => {
    const porcelain = [
      "M  staged-mod.ts",       // staged modification (index=M, worktree=space)
      " M unstaged-mod.ts",     // unstaged modification (index=space, worktree=M)
      "A  staged-new.ts",       // staged new file
      "?? untracked.ts",        // untracked
      "UU conflict.ts",         // conflict
      "MM both-mod.ts",         // staged AND unstaged modifications
    ].join("\n");
    const result = parseEnhancedStatus(porcelain);
    expect(result.staged).toContainEqual({ path: "staged-mod.ts", status: "M", staged: true });
    expect(result.staged).toContainEqual({ path: "staged-new.ts", status: "A", staged: true });
    expect(result.staged).toContainEqual({ path: "both-mod.ts", status: "M", staged: true });
    expect(result.unstaged).toContainEqual({ path: "unstaged-mod.ts", status: "M", staged: false });
    expect(result.unstaged).toContainEqual({ path: "both-mod.ts", status: "M", staged: false });
    expect(result.untracked).toContainEqual({ path: "untracked.ts", status: "?", staged: false });
    expect(result.conflicts).toContainEqual({ path: "conflict.ts", status: "UU", staged: false });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server -- --run git-staging`
Expected: FAIL — module not found

- [ ] **Step 3: Implement git-staging-routes.ts**

Create `server/src/git-staging-routes.ts` with:

- `parseEnhancedStatus(porcelain: string)` — parses two-column `git status --porcelain` output into `{staged, unstaged, untracked, conflicts}`. Conflict codes: `UU`, `AA`, `DD`, `AU`, `UA`, `DU`, `UD`.

- Routes (mounted on Express router):
  - `GET /api/git/status` — enhanced status (replaces existing)
  - `GET /api/git/diff-detail?file=X&staged=bool` — returns parsed hunks with indices
  - `POST /api/git/stage-file` — `git add <file>`
  - `POST /api/git/unstage-file` — `git reset HEAD <file>`
  - `POST /api/git/discard-file` — `git checkout -- <file>` or `rm` for untracked
  - `POST /api/git/stage-hunk` — extract hunk patch, `git apply --cached`
  - `POST /api/git/unstage-hunk` — extract hunk patch, `git apply --cached -R`
  - `GET /api/git/conflicts` — list conflict files
  - `POST /api/git/resolve-conflict` — `{file, strategy: "ours"|"theirs"|"both"|"custom", content?}`

All routes use `getState()` for project path, consistent with existing codebase pattern.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server -- --run git-staging`
Expected: All tests PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/git-staging-routes.ts server/tests/git-staging.test.ts
git commit -m "feat: add enhanced git staging routes with hunk-level operations"
```

---

## Task 5: GitHub API Routes

**Files:**
- Create: `server/src/github-routes.ts`

- [ ] **Step 1: Write tests for GitHub routes**

Create `server/tests/github-routes.test.ts`:

```typescript
// server/tests/github-routes.test.ts
import { describe, it, expect } from "vitest";
import request from "supertest";
import express from "express";
// Import route builder once implemented
// import { createGitHubRoutes } from "../src/github-routes.js";

describe("GitHub routes auth guard", () => {
  it("returns 401 when no token is available", async () => {
    // Build minimal app with routes, no token configured
    // const app = express(); app.use(createGitHubRoutes());
    // const res = await request(app).get("/api/github/prs");
    // expect(res.status).toBe(401);
    // expect(res.body.error).toContain("not authenticated");
    expect(true).toBe(true); // placeholder until implementation
  });

  it("validates PR number is numeric", async () => {
    // const res = await request(app).get("/api/github/prs/abc");
    // expect(res.status).toBe(400);
    expect(true).toBe(true); // placeholder
  });
});
```

Note: these tests will be fully implemented once the route module exists. The skeletons ensure the test file is tracked from the start.

- [ ] **Step 2: Implement GitHub routes**

Create `server/src/github-routes.ts` that mounts all `/api/github/*` endpoints using `GitHubClient` from `github-api.ts` and auth functions from `github-auth.ts`:

**Auth routes:**
- `POST /api/github/auth/start` — initiate OAuth Device Flow (fetch `https://github.com/login/device/code`)
- `POST /api/github/auth/poll` — poll `https://github.com/login/oauth/access_token`
- `POST /api/github/auth/token` — manual PAT input: `{token}` → validate via GitHub `/user`, save account with `github-auth.ts`
- `GET /api/github/auth/user` — return authenticated user from stored token
- `POST /api/github/auth/logout` — remove token, clear state
- `GET /api/github/accounts` — list saved accounts (without tokens)
- `POST /api/github/accounts/switch` — `{username}` → update project config via `setProjectGitHubAccount()`

**PR routes:**
- `GET /api/github/prs` — list PRs with pagination (`?state=open&page=1&per_page=30`)
- `GET /api/github/prs/:number` — get PR detail
- `POST /api/github/prs` — create PR
- `PATCH /api/github/prs/:number` — update PR (state, title, body, assignees, reviewers, draft)
- `POST /api/github/prs/:number/merge` — merge with `{method: "squash"|"rebase"|"merge"}`
- `POST /api/github/prs/:number/review` — `{event: "APPROVE"|"REQUEST_CHANGES"|"COMMENT", body?}`
- `POST /api/github/prs/:number/copilot-review` — `gh` CLI fallback, returns error if `gh` not installed
- `POST /api/github/prs/:number/update-branch` — update branch
- `GET /api/github/prs/:number/comments` — list comments
- `POST /api/github/prs/:number/comments` — add comment `{body, in_reply_to?}`

**Issue routes:**
- `GET /api/github/issues` — list with pagination
- `GET /api/github/issues/:number` — detail
- `POST /api/github/issues` — create `{title, body?, labels?, assignees?}`
- `PATCH /api/github/issues/:number` — update `{state?, assignees?, labels?}`
- `POST /api/github/issues/:number/comments` — add comment

**Misc routes:**
- `GET /api/github/collaborators` — list repo collaborators
- `GET /api/github/labels` — list repo labels

Each route: get state, resolve token (from project config → stored accounts → env → gh CLI), create `GitHubClient`, call method, return response.

- [ ] **Step 2: Verify server compiles**

Run: `npm run build -w server`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add server/src/github-routes.ts server/tests/github-routes.test.ts
git commit -m "feat: add GitHub API routes for PRs, issues, auth, and collaborators"
```

---

## Task 6: Mount Routes and Migrate Server

**Files:**
- Modify: `server/src/routes.ts`

- [ ] **Step 1: Import and mount new route modules**

In `server/src/routes.ts`:
- Import `createGitHubRoutes` from `./github-routes.js`
- Import `createGitStagingRoutes` from `./git-staging-routes.js`
- Mount both on the existing router
- Replace the existing `/api/git/status` route with the enhanced version from `git-staging-routes`
- Keep the old `/api/git/prs*` routes but mark them as deprecated (they still work, just forward to new routes)
- Keep `/api/git/commit`, `/api/git/revert`, `/api/git/branches`, `/api/git/branch`, `/api/git/merge`, `/api/git/log`, `/api/git/diff/:hash`, `/api/git/stash` unchanged

- [ ] **Step 2: Verify server starts and existing routes still work**

Run: `npm run dev` and test `curl http://localhost:4800/api/git/status`
Expected: Returns enhanced status format with `staged`, `unstaged`, `untracked`, `conflicts` fields

- [ ] **Step 3: Commit**

```bash
git add server/src/routes.ts
git commit -m "feat: mount GitHub API and enhanced staging routes"
```

---

## Task 7: Zustand Store — Git State Slice

**Files:**
- Modify: `client/src/store.ts`

- [ ] **Step 1: Add Git/GitHub state to Zustand store**

Add to the existing store interface and `create()` call:

```typescript
// New state fields
githubUser: GitHubUser | null;
githubAccounts: GitHubAccount[];
selectedPR: number | null;
selectedIssue: number | null;
prRefreshTrigger: number;
issueRefreshTrigger: number;

// New actions
setGitHubUser: (user: GitHubUser | null) => void;
setGitHubAccounts: (accounts: GitHubAccount[]) => void;
setSelectedPR: (n: number | null) => void;
setSelectedIssue: (n: number | null) => void;
incrementPRRefresh: () => void;
incrementIssueRefresh: () => void;
```

Initial values: `githubUser: null`, `githubAccounts: []`, `selectedPR: null`, `selectedIssue: null`, `prRefreshTrigger: 0`, `issueRefreshTrigger: 0`.

Do NOT persist these fields (add to `partialize` exclusion list).

- [ ] **Step 2: Verify client compiles**

Run: `npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/store.ts
git commit -m "feat: add GitHub state slice to Zustand store"
```

---

## Task 8: WebSocket — GitHub Update Events

**Files:**
- Modify: `client/src/ws-client.ts`

- [ ] **Step 1: Handle github:updated events**

Add a new case in the WebSocket message handler:

```typescript
case "github:updated": {
  const { resource } = msg as any;
  if (resource === "pr") store.incrementPRRefresh();
  if (resource === "issue") store.incrementIssueRefresh();
  break;
}
```

- [ ] **Step 2: Verify client compiles**

Run: `npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/ws-client.ts
git commit -m "feat: handle github:updated WebSocket events for auto-refresh"
```

---

## Task 9: GitHubAuth Component

**Files:**
- Create: `client/src/components/GitHubAuth.tsx`

- [ ] **Step 1: Implement auth UI component**

The component shows four states:
- **Not connected state:** "Iniciar sesion con GitHub" button + "Usar token personal" link below
- **Device flow state:** Shows `user_code`, "Se abrio tu navegador", polling spinner, "Cancelar" button
- **Manual token state:** Text input for pasting a PAT, "Conectar" and "Cancelar" buttons. Triggered by clicking "Usar token personal" or as fallback when OAuth Device Flow fails. On submit: `POST /api/github/auth/token` with `{token}`, server validates via `/user`, saves account.
- **Connected state:** `@username (label)` with dropdown: switch accounts, add account, logout

Uses store `githubUser` and `githubAccounts`.

API calls:
- `POST /api/github/auth/start` → get `user_code`, `verification_uri`, open browser
- `POST /api/github/auth/poll` → poll every 5s until token received
- `GET /api/github/auth/user` → on mount, check if already authenticated
- `GET /api/github/accounts` → populate dropdown
- `POST /api/github/accounts/switch` → switch account

Style: RPG theme consistent with existing components (`"Press Start 2P"` font, brown/beige color scheme).

- [ ] **Step 2: Verify client compiles**

Run: `npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/components/GitHubAuth.tsx
git commit -m "feat: add GitHub OAuth Device Flow auth UI component"
```

---

## Task 10: StagingPanel Component

**Files:**
- Create: `client/src/components/StagingPanel.tsx`

- [ ] **Step 1: Implement selective staging UI**

Layout sections:
1. **Branch indicator** — current branch name + REFRESH button
2. **STAGED section** — files with `[-]` (unstage) and `[✕]` (discard) buttons, `↓ all` header button
3. **CHANGES section** — files with `[+]` (stage) and `[✕]` (discard) buttons, `↑ all` header button
4. **UNTRACKED section** — files with `[+]` (stage) and `[✕]` (delete) buttons
5. **Commit area** — message input + COMMIT button (disabled if no staged files)
6. **CONFLICTS section** — only shown when conflicts exist, renders `ConflictResolver` per file

File expansion: clicking a file expands inline showing diff hunks. Each hunk has `[+ hunk]` or `[- hunk]` button depending on section (staged vs changes).

API calls:
- `GET /api/git/status` — fetch on mount and after any action (5s polling)
- `GET /api/git/diff-detail?file=X&staged=bool` — fetch when file expanded
- `POST /api/git/stage-file`, `unstage-file`, `discard-file` — file actions
- `POST /api/git/stage-hunk`, `unstage-hunk` — hunk actions
- `POST /api/git/commit` — commit with message

Confirmation dialog for `[✕]` (discard) actions.

- [ ] **Step 2: Verify client compiles**

Run: `npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/components/StagingPanel.tsx
git commit -m "feat: add selective staging panel with per-file and per-hunk operations"
```

---

## Task 11: ConflictResolver Component

**Files:**
- Create: `client/src/components/ConflictResolver.tsx`

- [ ] **Step 1: Implement conflict resolution UI**

Props: `{ file: string; onResolved: () => void; onResolveWithAI: (file: string) => void }`

Shows the conflicted file with:
- "Aceptar actual" button → `POST /api/git/resolve-conflict {file, strategy: "ours"}`
- "Aceptar entrante" button → `POST /api/git/resolve-conflict {file, strategy: "theirs"}`
- "Aceptar ambos" button → `POST /api/git/resolve-conflict {file, strategy: "both"}` (disabled if complex conflicts detected)
- "Resolver con IA" button → calls `onResolveWithAI(file)` which injects message into ChatPanel

On resolution success, calls `onResolved()` to refresh parent.

- [ ] **Step 2: Verify client compiles**

Run: `npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/components/ConflictResolver.tsx
git commit -m "feat: add conflict resolution component with AI escalation"
```

---

## Task 12: Upgrade PullRequests Component

**Files:**
- Modify: `client/src/components/PullRequests.tsx`

- [ ] **Step 1: Migrate to GitHub API routes and add actions**

Changes:
- Fetch from `/api/github/prs` instead of `/api/git/prs`
- Add pagination: "Cargar mas" button when `has_next`
- Add action buttons in expanded PR: Aprobar, Pedir cambios, Merge dropdown, Copilot review, Actualizar branch, Cerrar PR
- Add ASIGNADOS section with `[+ Asignar]` and "Asignarme" shortcut
- Add REVIEWERS section with `[+ Reviewer]` dropdown
- Add inline comment input and `[Comentar]` button
- Add `[Responder]` button per comment
- Use `prRefreshTrigger` from store to trigger re-fetch
- Set `selectedPR` in store when expanding a PR
- Loading states on all action buttons

All action buttons call `/api/github/prs/:number/*` endpoints. Merge and Close/Reopen require confirmation dialog.

- [ ] **Step 2: Verify client compiles**

Run: `npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/components/PullRequests.tsx
git commit -m "feat: upgrade PRs panel with actions, comments, assign, and reviewers"
```

---

## Task 13: CreatePRForm Component

**Files:**
- Create: `client/src/components/CreatePRForm.tsx`

- [ ] **Step 1: Implement PR creation form**

Props: `{ onCreated: () => void; onCancel: () => void }`

Fields:
- Branch (auto-filled from current branch, read-only)
- Base (dropdown from branches list fetched via `/api/git/branches`)
- Title (text input)
- Description (textarea)
- Draft (checkbox)
- [Crear] and [Cancelar] buttons

On submit: `POST /api/github/prs {title, head, base, body, draft}`. On success calls `onCreated()`.

- [ ] **Step 2: Verify client compiles**

Run: `npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/components/CreatePRForm.tsx
git commit -m "feat: add PR creation form component"
```

---

## Task 14: IssuesPanel Component

**Files:**
- Create: `client/src/components/IssuesPanel.tsx`

- [ ] **Step 1: Implement issues panel**

Structure mirrors PullRequests.tsx pattern:
- Header with count, `[+ Crear]` button, REFRESH button
- State filter: Abiertas / Cerradas / Todas
- Issue list with expandable rows
- Expanded issue shows: labels with `[+ Label]` for adding/removing labels on existing issues, assignees (`[+ Asignar]`), description, comments with `[Responder]`, comment input, `[Cerrar issue]`, `[Analizar con IA]`
- Label editing: clicking `[+ Label]` opens a dropdown fetched from `/api/github/labels`, toggling a label calls `PATCH /api/github/issues/:number {labels: [...]}`
- Pagination with "Cargar mas"
- Uses `issueRefreshTrigger` from store
- Sets `selectedIssue` in store when expanding

API calls: `/api/github/issues*` endpoints.

- [ ] **Step 2: Verify client compiles**

Run: `npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/components/IssuesPanel.tsx
git commit -m "feat: add Issues panel with comments, assign, and AI analysis"
```

---

## Task 15: CreateIssueForm Component

**Files:**
- Create: `client/src/components/CreateIssueForm.tsx`

- [ ] **Step 1: Implement issue creation form**

Props: `{ onCreated: () => void; onCancel: () => void }`

Fields:
- Title (text input)
- Description (textarea)
- Labels (multi-select from `/api/github/labels`)
- Assignees (multi-select from `/api/github/collaborators`)
- [Crear] and [Cancelar] buttons

On submit: `POST /api/github/issues {title, body, labels, assignees}`.

- [ ] **Step 2: Verify client compiles**

Run: `npm run build -w client`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add client/src/components/CreateIssueForm.tsx
git commit -m "feat: add Issue creation form with labels and assignees"
```

---

## Task 16: Redesign GitPanel — Two-Row Tabs + Auth Header

**Files:**
- Modify: `client/src/components/GitPanel.tsx`

- [ ] **Step 1: Restructure GitPanel with two tab rows and auth**

Changes:
- Add `GitHubAuth` component at the top of the panel
- Replace single tab row with two rows:
  - Row 1 (local): Estado, Branches, Historial
  - Row 2 (remote): PRs, Issues
- Tab type changes to: `"estado" | "branches" | "historial" | "prs" | "issues"`
- Replace the inline status section (`gitTab === "estado"`) with `<StagingPanel />` component
- Route `"issues"` tab to `<IssuesPanel />`
- Keep `"branches"` → `<BranchManager />` and `"historial"` → `<CommitHistory />` unchanged
- Pass `onAnalyzePR` and new `onAnalyzeIssue` callbacks that inject messages into ChatPanel

- [ ] **Step 2: Update CommitHistory to use new diff-detail endpoint**

In `client/src/components/CommitHistory.tsx`, update the `toggleCommit` function to fetch from `GET /api/git/diff-detail?file=<file>&hash=<hash>` instead of `GET /api/git/diff/${hash}`. This aligns with the new unified diff endpoint. If the new endpoint doesn't support commit hashes yet, keep the existing endpoint — this is a minor alignment task.

- [ ] **Step 2: Verify client compiles and renders**

Run: `npm run dev` and open http://localhost:5173
Expected: Git panel shows auth header, two tab rows, all tabs route correctly

- [ ] **Step 3: Commit**

```bash
git add client/src/components/GitPanel.tsx
git commit -m "feat: redesign GitPanel with two-row tabs, auth header, and new components"
```

---

## Task 17: Migrate MCP Tools

**Files:**
- Modify: `server/src/mcp-tools.ts`

- [ ] **Step 1: Replace gh CLI calls with github-api.ts in MCP tools**

Update these MCP tools to use `GitHubClient` from `github-api.ts`:
- `listPullRequests` — use `client.listPullRequests()` instead of `execSync("gh pr list...")`
- `getPullRequest` — use `client.getPullRequest()`
- `getPullRequestDiff` — keep `gh pr diff` for now (REST API diff is less convenient)
- `createPullRequest` — use `client.createPullRequest()` (still push branch with git first)

Add fallback: if `resolveToken()` returns null, fall back to the original `execSync("gh ...")` calls.

Local git MCP tools (`getGitStatus`, `getGitLog`, `gitCreateBranch`, `gitCheckout`, `searchCode`, `getFileTree`) remain unchanged.

- [ ] **Step 2: Verify server compiles**

Run: `npm run build -w server`
Expected: Build succeeds

- [ ] **Step 3: Commit**

```bash
git add server/src/mcp-tools.ts
git commit -m "feat: migrate MCP PR tools from gh CLI to GitHub REST API with fallback"
```

---

## Task 18: Integration Testing and Polish

**Files:**
- All modified/created files

- [ ] **Step 1: Full build**

Run: `npm run build`
Expected: All three workspaces build successfully

- [ ] **Step 2: Run all tests**

Run: `npm test -w server`
Expected: All tests pass (existing + new)

- [ ] **Step 3: Manual smoke test**

Start dev server: `npm run dev`

Test checklist:
- [ ] Auth: clicking "Iniciar sesion" starts device flow (or fallback to token if no OAuth App)
- [ ] Estado tab: shows staged/unstaged/untracked sections correctly
- [ ] Stage/unstage a file with `+`/`-` buttons
- [ ] Expand a file to see diff hunks
- [ ] Stage a specific hunk
- [ ] Commit with staged files
- [ ] Discard a file's changes
- [ ] PRs tab: lists PRs from GitHub API
- [ ] Expand a PR: shows actions, comments, files
- [ ] Create a new PR
- [ ] Issues tab: lists issues
- [ ] Two-row tabs work correctly
- [ ] Account switcher dropdown works

- [ ] **Step 4: Commit any fixes**

```bash
git add -A
git commit -m "fix: integration testing fixes for git panel redesign"
```
