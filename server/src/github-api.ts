import { execSync } from "node:child_process";
import type { PaginatedResponse } from "@oficina/shared";

// --- Helper functions ---

export function parseGitHubUrl(url: string): { owner: string; repo: string } {
  // SSH: git@github.com:owner/repo.git
  const sshMatch = url.match(/^git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/);
  if (sshMatch) {
    return { owner: sshMatch[1], repo: sshMatch[2] };
  }

  // HTTPS: https://github.com/owner/repo.git or https://github.com/owner/repo
  const httpsMatch = url.match(/^https?:\/\/github\.com\/([^/]+)\/(.+?)(?:\.git)?$/);
  if (httpsMatch) {
    return { owner: httpsMatch[1], repo: httpsMatch[2] };
  }

  throw new Error(`Cannot parse GitHub URL: ${url}`);
}

export function getRepoInfo(cwd: string): { owner: string; repo: string } {
  const url = execSync("git remote get-url origin", { cwd, encoding: "utf-8" }).trim();
  return parseGitHubUrl(url);
}

export function parseLinkHeader(header: string | null): { hasNext: boolean } {
  if (!header) return { hasNext: false };
  const hasNext = /rel="next"/.test(header);
  return { hasNext };
}

// --- Types ---

interface RequestResult<T> {
  data: T;
  rateLimitWarning?: boolean;
}

// --- GitHubClient class ---

export class GitHubClient {
  private token: string;
  private owner: string;
  private repo: string;

  constructor(token: string, owner: string, repo: string) {
    this.token = token;
    this.owner = owner;
    this.repo = repo;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<RequestResult<T>> {
    const url = `https://api.github.com${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    };

    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const remaining = res.headers.get("X-RateLimit-Remaining");
    const remainingNum = remaining !== null ? parseInt(remaining, 10) : null;

    // Rate limit check: 403 with reset header
    if (res.status === 403) {
      const resetHeader = res.headers.get("X-RateLimit-Reset");
      if (resetHeader) {
        throw { error: "rate_limit", resetsAt: parseInt(resetHeader, 10) };
      }
    }

    if (!res.ok) {
      let message = `GitHub API error: ${res.status}`;
      try {
        const errorBody = (await res.json()) as { message?: string };
        if (errorBody.message) message = errorBody.message;
      } catch {
        // ignore parse error
      }
      throw new Error(message);
    }

    // Warn on low rate limit
    if (remainingNum !== null && remainingNum < 100) {
      console.warn(`GitHub API rate limit low: ${remainingNum} remaining`);
    }

    const linkHeader = res.headers.get("Link");
    const data = await res.json() as T;

    const result: RequestResult<T> = { data };
    if (remainingNum !== null && remainingNum < 10) {
      result.rateLimitWarning = true;
    }

    // Attach link header to result for paginated methods
    (result as any)._linkHeader = linkHeader;

    return result;
  }

  private async paginatedRequest<T>(
    method: string,
    path: string,
    page = 1,
    perPage = 30
  ): Promise<PaginatedResponse<T>> {
    const separator = path.includes("?") ? "&" : "?";
    const fullPath = `${path}${separator}page=${page}&per_page=${perPage}`;
    const result = await this.request<T[]>(method, fullPath);
    const linkHeader = (result as any)._linkHeader as string | null;
    const { hasNext } = parseLinkHeader(linkHeader);
    return {
      items: result.data,
      pagination: { page, per_page: perPage, has_next: hasNext },
    };
  }

  // --- Pull Requests ---

  async listPullRequests(
    state = "open",
    page = 1,
    perPage = 30
  ): Promise<PaginatedResponse<any>> {
    const path = `/repos/${this.owner}/${this.repo}/pulls?state=${state}`;
    return this.paginatedRequest("GET", path, page, perPage);
  }

  async getPullRequest(number: number): Promise<any> {
    const result = await this.request("GET", `/repos/${this.owner}/${this.repo}/pulls/${number}`);
    return result.data;
  }

  async listPRFiles(number: number): Promise<any[]> {
    const result = await this.request<any[]>("GET", `/repos/${this.owner}/${this.repo}/pulls/${number}/files?per_page=100`);
    return result.data;
  }

  async createPullRequest(
    title: string,
    head: string,
    base: string,
    body?: string,
    draft?: boolean
  ): Promise<any> {
    const result = await this.request("POST", `/repos/${this.owner}/${this.repo}/pulls`, {
      title,
      head,
      base,
      body,
      draft,
    });
    return result.data;
  }

  async mergePullRequest(
    number: number,
    method: "merge" | "squash" | "rebase" = "merge",
    title?: string,
    message?: string
  ): Promise<any> {
    const result = await this.request(
      "PUT",
      `/repos/${this.owner}/${this.repo}/pulls/${number}/merge`,
      {
        merge_method: method,
        commit_title: title,
        commit_message: message,
      }
    );
    return result.data;
  }

  async updatePullRequest(number: number, updates: Record<string, any>): Promise<any> {
    const result = await this.request(
      "PATCH",
      `/repos/${this.owner}/${this.repo}/pulls/${number}`,
      updates
    );
    return result.data;
  }

  async createReview(number: number, event: string, body?: string): Promise<any> {
    const result = await this.request(
      "POST",
      `/repos/${this.owner}/${this.repo}/pulls/${number}/reviews`,
      { event, body }
    );
    return result.data;
  }

  async updatePRBranch(number: number): Promise<any> {
    const result = await this.request(
      "PUT",
      `/repos/${this.owner}/${this.repo}/pulls/${number}/update-branch`
    );
    return result.data;
  }

  // --- PR Comments ---

  async listPRComments(
    number: number,
    page = 1,
    perPage = 30
  ): Promise<PaginatedResponse<any>> {
    const path = `/repos/${this.owner}/${this.repo}/issues/${number}/comments`;
    return this.paginatedRequest("GET", path, page, perPage);
  }

  async addPRComment(number: number, body: string): Promise<any> {
    const result = await this.request(
      "POST",
      `/repos/${this.owner}/${this.repo}/issues/${number}/comments`,
      { body }
    );
    return result.data;
  }

  // --- Issues ---

  async listIssues(
    state = "open",
    page = 1,
    perPage = 30
  ): Promise<PaginatedResponse<any>> {
    const path = `/repos/${this.owner}/${this.repo}/issues?state=${state}`;
    const paginated = await this.paginatedRequest<any>("GET", path, page, perPage);
    // Filter out PRs (issues API returns PRs too)
    paginated.items = paginated.items.filter((item: any) => !item.pull_request);
    return paginated;
  }

  async getIssue(number: number): Promise<any> {
    const result = await this.request("GET", `/repos/${this.owner}/${this.repo}/issues/${number}`);
    return result.data;
  }

  async createIssue(
    title: string,
    body?: string,
    labels?: string[],
    assignees?: string[]
  ): Promise<any> {
    const result = await this.request(
      "POST",
      `/repos/${this.owner}/${this.repo}/issues`,
      { title, body, labels, assignees }
    );
    return result.data;
  }

  async updateIssue(number: number, updates: Record<string, any>): Promise<any> {
    const result = await this.request(
      "PATCH",
      `/repos/${this.owner}/${this.repo}/issues/${number}`,
      updates
    );
    return result.data;
  }

  async addIssueComment(number: number, body: string): Promise<any> {
    const result = await this.request(
      "POST",
      `/repos/${this.owner}/${this.repo}/issues/${number}/comments`,
      { body }
    );
    return result.data;
  }

  // --- Misc ---

  async listCollaborators(): Promise<any[]> {
    const result = await this.request<any[]>(
      "GET",
      `/repos/${this.owner}/${this.repo}/collaborators`
    );
    return result.data;
  }

  async listLabels(): Promise<any[]> {
    const result = await this.request<any[]>(
      "GET",
      `/repos/${this.owner}/${this.repo}/labels`
    );
    return result.data;
  }

  async getAuthenticatedUser(): Promise<any> {
    const result = await this.request("GET", "/user");
    return result.data;
  }
}
