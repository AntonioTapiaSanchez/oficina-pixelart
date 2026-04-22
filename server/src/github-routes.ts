import { Router } from "express";
import { execFileSync } from "child_process";
import { GitHubClient, getRepoInfo } from "./github-api.js";
import {
  resolveToken,
  ensureKeyfile,
  saveAccount,
  loadAccounts,
  removeAccount,
  setProjectGitHubAccount,
  getProjectGitHubAccount,
  DEFAULT_ACCOUNTS_FILE,
} from "./github-auth.js";
import { getState } from "./state.js";

// --- Module-level device_code storage for OAuth Device Flow ---

let pendingDeviceCode: string | null = null;

// --- Default GitHub OAuth Client ID ---

const DEFAULT_CLIENT_ID = process.env.GITHUB_CLIENT_ID ?? "";

// --- Shared helper ---

async function getClient(projectPath: string): Promise<GitHubClient> {
  const token = await resolveToken(projectPath);
  if (!token) throw new Error("Not authenticated with GitHub");
  const { owner, repo } = getRepoInfo(projectPath);
  return new GitHubClient(token, owner, repo);
}

// --- Router factory ---

export function createGitHubRoutes(): Router {
  const router = Router();

  // ── Auth Routes ────────────────────────────────────────────────────────────

  // POST /api/github/auth/start — OAuth Device Flow initiation
  router.post("/api/github/auth/start", async (_req, res) => {
    try {
      const client_id = DEFAULT_CLIENT_ID;
      if (!client_id) {
        res.status(400).json({ error: "GITHUB_CLIENT_ID no configurado. Usa un token personal en su lugar." });
        return;
      }
      const response = await fetch("https://github.com/login/device/code", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ client_id, scope: "repo read:org read:user" }),
      });

      const data = (await response.json()) as {
        user_code?: string;
        verification_uri?: string;
        device_code?: string;
        expires_in?: number;
        interval?: number;
        error?: string;
        error_description?: string;
      };

      if (data.error || !data.device_code) {
        res.status(400).json({ error: data.error_description ?? data.error ?? "Failed to start device flow" });
        return;
      }

      pendingDeviceCode = data.device_code;

      res.json({
        user_code: data.user_code,
        verification_uri: data.verification_uri,
        device_code: data.device_code,
        expires_in: data.expires_in,
        interval: data.interval,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/auth/poll — Poll for OAuth Device Flow completion
  router.post("/api/github/auth/poll", async (req, res) => {
    try {
      const state = getState();
      const client_id = DEFAULT_CLIENT_ID;
      const device_code = pendingDeviceCode;

      if (!device_code) {
        res.status(400).json({ error: "No pending device flow. Call /auth/start first." });
        return;
      }

      const response = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          client_id,
          device_code,
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        }),
      });

      const data = (await response.json()) as {
        access_token?: string;
        error?: string;
        interval?: number;
      };

      if (data.access_token) {
        // Fetch user info
        const userRes = await fetch("https://api.github.com/user", {
          headers: {
            Authorization: `Bearer ${data.access_token}`,
            Accept: "application/vnd.github+json",
          },
        });
        const user = (await userRes.json()) as { login: string; avatar_url: string };

        const key = ensureKeyfile();
        const accountInfo = {
          username: user.login,
          label: "GitHub",
          avatarUrl: user.avatar_url,
        };

        saveAccount(DEFAULT_ACCOUNTS_FILE, key, accountInfo, data.access_token);

        if (state?.path) {
          setProjectGitHubAccount(state.path, user.login);
        }

        pendingDeviceCode = null;

        res.json({
          success: true,
          user: {
            username: user.login,
            label: "GitHub",
            avatarUrl: user.avatar_url,
          },
        });
        return;
      }

      if (data.error === "authorization_pending") {
        res.json({ pending: true });
        return;
      }

      if (data.error === "slow_down") {
        res.json({ pending: true, interval: data.interval });
        return;
      }

      if (data.error === "expired_token" || data.error === "access_denied") {
        pendingDeviceCode = null;
        res.json({ error: data.error });
        return;
      }

      res.json({ error: data.error ?? "Unknown error" });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/auth/token — Manual PAT input
  router.post("/api/github/auth/token", async (req, res) => {
    try {
      const state = getState();
      const { token, label } = req.body as { token?: string; label?: string };

      if (!token || typeof token !== "string") {
        res.status(400).json({ error: "token_required" });
        return;
      }

      const userRes = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
        },
      });

      if (!userRes.ok) {
        res.status(401).json({ error: "Invalid token" });
        return;
      }

      const user = (await userRes.json()) as { login: string; avatar_url: string };

      const key = ensureKeyfile();
      const accountInfo = {
        username: user.login,
        label: label ?? "GitHub",
        avatarUrl: user.avatar_url,
      };

      saveAccount(DEFAULT_ACCOUNTS_FILE, key, accountInfo, token);

      if (state?.path) {
        setProjectGitHubAccount(state.path, user.login);
      }

      res.json({
        success: true,
        user: {
          username: user.login,
          label: label ?? "GitHub",
          avatarUrl: user.avatar_url,
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // GET /api/github/auth/user — Get authenticated user info
  router.get("/api/github/auth/user", async (_req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const token = await resolveToken(state.path);

      if (!token) {
        res.json({ authenticated: false });
        return;
      }

      const { owner, repo } = getRepoInfo(state.path);
      const client = new GitHubClient(token, owner, repo);
      const user = await client.getAuthenticatedUser();

      res.json({ authenticated: true, user });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/auth/logout
  router.post("/api/github/auth/logout", async (req, res) => {
    try {
      const state = getState();
      const { username } = req.body as { username?: string };

      if (username) {
        removeAccount(DEFAULT_ACCOUNTS_FILE, username);
      }

      // Clear project config
      if (state?.path) {
        // Set to empty to clear — there's no dedicated clearProjectGitHubAccount,
        // so we use setProjectGitHubAccount with a sentinel and handle via
        // writing an empty string; workaround: overwrite with empty username
        try {
          setProjectGitHubAccount(state.path, "");
        } catch {
          // ignore if clearing fails
        }
      }

      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // GET /api/github/accounts — List accounts (without tokens), including env/gh fallback
  router.get("/api/github/accounts", async (_req, res) => {
    try {
      const key = ensureKeyfile();
      const stored = loadAccounts(DEFAULT_ACCOUNTS_FILE, key);
      const accountList = stored.map((a) => ({
        username: a.username,
        label: a.label,
        avatarUrl: a.avatarUrl,
        source: "stored",
      }));

      // Include env/gh account if not already in stored accounts
      const envToken = process.env.GITHUB_TOKEN;
      let ghToken: string | null = null;
      if (!envToken) {
        try { ghToken = require("child_process").execSync("gh auth token", { encoding: "utf8" }).trim(); } catch {}
      }
      const fallbackToken = envToken || ghToken;
      if (fallbackToken) {
        try {
          const r = await fetch("https://api.github.com/user", {
            headers: { Authorization: `Bearer ${fallbackToken}`, Accept: "application/vnd.github+json" },
          });
          if (r.ok) {
            const u = await r.json() as { login: string; avatar_url: string; name: string };
            if (!accountList.some(a => a.username === u.login)) {
              accountList.push({
                username: u.login,
                label: u.name || (envToken ? "env" : "gh cli"),
                avatarUrl: u.avatar_url,
                source: "env",
              });
            }
          }
        } catch {}
      }

      res.json({ accounts: accountList });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/accounts/switch
  router.post("/api/github/accounts/switch", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const { username } = req.body as { username?: string };

      if (!username || typeof username !== "string") {
        res.status(400).json({ error: "username_required" });
        return;
      }

      setProjectGitHubAccount(state.path, username);

      // Return updated user info and account list so UI refreshes
      let user = null;
      const token = await resolveToken(state.path);
      try {
        if (token) {
          const r = await fetch("https://api.github.com/user", {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
          });
          if (r.ok) {
            const u = await r.json() as { login: string; avatar_url: string; name: string; email: string | null };
            user = { login: u.login, avatarUrl: u.avatar_url, name: u.name };

            // Configure git for this project so push/pull use the right account
            const { execSync } = await import("child_process");
            const opts = { cwd: state.path, stdio: "ignore" as const };
            try {
              execSync(`git config user.name "${u.login}"`, opts);
              // Get primary email (public email may be null)
              let email = u.email;
              if (!email) {
                try {
                  const emailRes = await fetch("https://api.github.com/user/emails", {
                    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
                  });
                  if (emailRes.ok) {
                    const emails = await emailRes.json() as Array<{ email: string; primary: boolean }>;
                    email = emails.find(e => e.primary)?.email || emails[0]?.email || null;
                  }
                } catch {}
              }
              if (email) execSync(`git config user.email "${email}"`, opts);

              // Write token to a temp credential file and point git to it (avoids token in .git/config)
              const { join: pjoin } = await import("path");
              const { writeFileSync: wfs, chmodSync } = await import("fs");
              const credFile = pjoin(state.path, ".git", ".oficina-credentials");
              wfs(credFile, `https://${u.login}:${token}@github.com\n`, "utf-8");
              chmodSync(credFile, 0o600);
              execSync(`git config credential.helper "store --file=.git/.oficina-credentials"`, opts);
            } catch {}
          }
        }
      } catch {}
      const key = ensureKeyfile();
      const accounts = loadAccounts(DEFAULT_ACCOUNTS_FILE, key);
      res.json({
        ok: true,
        user,
        accounts: accounts.map((a) => ({
          username: a.username,
          label: a.label,
          avatarUrl: a.avatarUrl,
        })),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // ── PR Routes ──────────────────────────────────────────────────────────────

  // GET /api/github/prs
  router.get("/api/github/prs", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const client = await getClient(state.path);
      const prState = (req.query.state as string) ?? "open";
      const page = parseInt((req.query.page as string) ?? "1", 10);
      const perPage = parseInt((req.query.per_page as string) ?? "30", 10);

      const result = await client.listPullRequests(prState, page, perPage);

      res.json(result);
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // GET /api/github/prs/:number
  router.get("/api/github/prs/:number", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid PR number" });
        return;
      }

      const client = await getClient(state.path);
      const [pr, files] = await Promise.all([
        client.getPullRequest(number),
        client.listPRFiles(number),
      ]);
      pr.files = files.map((f: any) => ({
        path: f.filename,
        filename: f.filename,
        status: f.status === "added" ? "A" : f.status === "removed" ? "D" : f.status === "renamed" ? "R" : "M",
        additions: f.additions || 0,
        deletions: f.deletions || 0,
      }));

      res.json({ pr });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/prs
  router.post("/api/github/prs", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const { title, head, base, body, draft } = req.body as {
        title?: string;
        head?: string;
        base?: string;
        body?: string;
        draft?: boolean;
      };

      if (!title || !head || !base) {
        res.status(400).json({ error: "title, head, and base are required" });
        return;
      }

      const client = await getClient(state.path);
      const pr = await client.createPullRequest(title, head, base, body, draft);

      res.json({ pr });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // PATCH /api/github/prs/:number
  router.patch("/api/github/prs/:number", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid PR number" });
        return;
      }

      const { reviewers, ...updates } = req.body as {
        state?: string;
        title?: string;
        body?: string;
        assignees?: string[];
        draft?: boolean;
        reviewers?: string[];
      };

      const client = await getClient(state.path);

      // Request reviewers via separate endpoint if provided
      if (reviewers && reviewers.length > 0) {
        const { owner, repo } = getRepoInfo(state.path);
        const token = await resolveToken(state.path);
        const rvRes = await fetch(
          `https://api.github.com/repos/${owner}/${repo}/pulls/${number}/requested_reviewers`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/vnd.github+json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ reviewers }),
          }
        );
        if (!rvRes.ok) {
          const err = await rvRes.json().catch(() => ({}));
          console.error(`[github] Failed to request reviewers:`, err);
        }
      }

      const pr = await client.updatePullRequest(number, updates);

      // Re-fetch to get the updated PR with reviewers included
      const updated = await client.getPullRequest(number);
      res.json({ pr: updated });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // DELETE /api/github/prs/:number/reviewers — Remove requested reviewers
  router.delete("/api/github/prs/:number/reviewers", async (req, res) => {
    try {
      const state = getState();
      if (!state) { res.status(400).json({ error: "No project connected" }); return; }
      const number = parseInt(req.params.number, 10);
      const { reviewers } = req.body as { reviewers?: string[] };
      if (!reviewers?.length) { res.status(400).json({ error: "reviewers required" }); return; }
      const { owner, repo } = getRepoInfo(state.path);
      const token = await resolveToken(state.path);
      const rvRes = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/pulls/${number}/requested_reviewers`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
          body: JSON.stringify({ reviewers }),
        }
      );
      if (!rvRes.ok) {
        const err = await rvRes.json().catch(() => ({}));
        res.status(rvRes.status).json({ error: (err as any).message || "Failed to remove reviewer" });
        return;
      }
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/prs/:number/merge
  router.post("/api/github/prs/:number/merge", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid PR number" });
        return;
      }

      const { method, title, message } = req.body as {
        method?: "merge" | "squash" | "rebase";
        title?: string;
        message?: string;
      };

      const client = await getClient(state.path);
      const result = await client.mergePullRequest(number, method, title, message);

      res.json(result);
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/prs/:number/review
  router.post("/api/github/prs/:number/review", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid PR number" });
        return;
      }

      const { event, body } = req.body as { event?: string; body?: string };

      if (!event) {
        res.status(400).json({ error: "event is required" });
        return;
      }

      const client = await getClient(state.path);
      const review = await client.createReview(number, event, body);

      res.json({ review });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/prs/:number/copilot-review
  router.post("/api/github/prs/:number/copilot-review", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid PR number" });
        return;
      }

      try {
        execFileSync("gh", ["pr", "review", String(number), "--request-copilot"], {
          cwd: state.path,
        });
        res.json({ ok: true });
      } catch {
        res.status(500).json({ error: "gh CLI not available or Copilot review not supported" });
      }
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/prs/:number/update-branch
  router.post("/api/github/prs/:number/update-branch", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid PR number" });
        return;
      }

      const client = await getClient(state.path);
      const result = await client.updatePRBranch(number);

      res.json(result);
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // GET /api/github/prs/:number/comments
  router.get("/api/github/prs/:number/comments", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid PR number" });
        return;
      }

      const page = parseInt((req.query.page as string) ?? "1", 10);
      const perPage = parseInt((req.query.per_page as string) ?? "30", 10);

      const client = await getClient(state.path);
      const result = await client.listPRComments(number, page, perPage);

      res.json(result);
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/prs/:number/comments
  router.post("/api/github/prs/:number/comments", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid PR number" });
        return;
      }

      const { body } = req.body as { body?: string };

      if (!body) {
        res.status(400).json({ error: "body is required" });
        return;
      }

      const client = await getClient(state.path);
      const comment = await client.addPRComment(number, body);

      res.json({ comment });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // GET /api/github/prs/:number/diff
  router.get("/api/github/prs/:number/diff", async (req, res) => {
    try {
      const state = getState();
      if (!state) { res.status(400).json({ error: "No project connected" }); return; }

      const number = parseInt(req.params.number, 10);
      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid PR number" }); return;
      }

      const client = await getClient(state.path);
      const rawFiles = await client.listPRFiles(number);

      // Parse the `patch` field from each file into hunks matching the client format
      const files = rawFiles.map((f: any) => {
        const hunks: Array<{ header: string; lines: Array<{ type: string; content: string }> }> = [];
        if (f.patch) {
          let currentHunk: (typeof hunks)[0] | null = null;
          for (const line of f.patch.split("\n")) {
            if (line.startsWith("@@")) {
              currentHunk = { header: line, lines: [] };
              hunks.push(currentHunk);
            } else if (currentHunk) {
              if (line.startsWith("+")) {
                currentHunk.lines.push({ type: "add", content: line.slice(1) });
              } else if (line.startsWith("-")) {
                currentHunk.lines.push({ type: "del", content: line.slice(1) });
              } else if (line.startsWith(" ")) {
                currentHunk.lines.push({ type: "context", content: line.slice(1) });
              }
            }
          }
        }
        return {
          filename: f.filename,
          status: f.status === "added" ? "A" : f.status === "removed" ? "D" : f.status === "renamed" ? "R" : "M",
          additions: f.additions || 0,
          deletions: f.deletions || 0,
          hunks,
        };
      });

      res.json({ files });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message }); return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // ── Issue Routes ───────────────────────────────────────────────────────────

  // GET /api/github/issues
  router.get("/api/github/issues", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const client = await getClient(state.path);
      const issueState = (req.query.state as string) ?? "open";
      const page = parseInt((req.query.page as string) ?? "1", 10);
      const perPage = parseInt((req.query.per_page as string) ?? "30", 10);

      const result = await client.listIssues(issueState, page, perPage);

      res.json(result);
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // GET /api/github/issues/:number
  router.get("/api/github/issues/:number", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid issue number" });
        return;
      }

      const client = await getClient(state.path);
      const issue = await client.getIssue(number);

      res.json({ issue });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/issues
  router.post("/api/github/issues", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const { title, body, labels, assignees } = req.body as {
        title?: string;
        body?: string;
        labels?: string[];
        assignees?: string[];
      };

      if (!title) {
        res.status(400).json({ error: "title is required" });
        return;
      }

      const client = await getClient(state.path);
      const issue = await client.createIssue(title, body, labels, assignees);

      res.json({ issue });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // PATCH /api/github/issues/:number
  router.patch("/api/github/issues/:number", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid issue number" });
        return;
      }

      const updates = req.body as {
        state?: string;
        assignees?: string[];
        labels?: string[];
      };

      const client = await getClient(state.path);
      const issue = await client.updateIssue(number, updates);

      res.json({ issue });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // POST /api/github/issues/:number/comments
  router.post("/api/github/issues/:number/comments", async (req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const number = parseInt(req.params.number, 10);

      if (!Number.isInteger(number) || number <= 0) {
        res.status(400).json({ error: "Invalid issue number" });
        return;
      }

      const { body } = req.body as { body?: string };

      if (!body) {
        res.status(400).json({ error: "body is required" });
        return;
      }

      const client = await getClient(state.path);
      const comment = await client.addIssueComment(number, body);

      res.json({ comment });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // ── Misc Routes ────────────────────────────────────────────────────────────

  // GET /api/github/collaborators
  router.get("/api/github/collaborators", async (_req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const client = await getClient(state.path);
      const collabs = await client.listCollaborators();

      res.json({ collaborators: collabs });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  // GET /api/github/labels
  router.get("/api/github/labels", async (_req, res) => {
    try {
      const state = getState();

      if (!state) {
        res.status(400).json({ error: "No project connected" });
        return;
      }

      const client = await getClient(state.path);
      const labels = await client.listLabels();

      res.json({ labels });
    } catch (err: any) {
      if (err.message === "Not authenticated with GitHub") {
        res.status(401).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: err.message ?? "Unknown error" });
    }
  });

  return router;
}
