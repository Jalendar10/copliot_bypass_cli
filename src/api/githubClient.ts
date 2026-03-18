import type { PullRequest } from "../types/index";
import { httpsRequest } from "./httpClient";

export class GitHubClient {
  constructor(
    private token: string,
    private host = "api.github.com"
  ) {}

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "VSCode-PR-Monitor/1.0",
      ...extra,
    };
  }

  async listOpenPRs(
    repoId: string,
    owner: string,
    repo: string,
    baseBranch: string
  ): Promise<PullRequest[]> {
    const res = await httpsRequest({
      hostname: this.host,
      path: `/repos/${owner}/${repo}/pulls?state=open&base=${encodeURIComponent(baseBranch)}&per_page=100`,
      method: "GET",
      headers: this.headers(),
    });

    if (res.status !== 200) {
      throw new Error(`GitHub listPRs ${res.status}: ${res.data}`);
    }

    const items = JSON.parse(res.data) as GHPullRequest[];
    return items
      .filter((pr) => !pr.draft)
      .map((pr) => ({
        repoId,
        platform: "github" as const,
        number: pr.number,
        title: pr.title,
        author: pr.user?.login ?? "unknown",
        headBranch: pr.head?.ref ?? "",
        baseBranch: pr.base?.ref ?? "",
        url: pr.html_url,
        isDraft: pr.draft ?? false,
        linesAdded: pr.additions ?? 0,
        linesRemoved: pr.deletions ?? 0,
        filesChanged: pr.changed_files ?? 0,
        createdAt: pr.created_at,
        updatedAt: pr.updated_at,
      }));
  }

  async getDiff(owner: string, repo: string, prNumber: number): Promise<string> {
    const res = await httpsRequest({
      hostname: this.host,
      path: `/repos/${owner}/${repo}/pulls/${prNumber}`,
      method: "GET",
      headers: this.headers({ Accept: "application/vnd.github.diff" }),
    });

    if (res.status !== 200) {
      throw new Error(`GitHub getDiff ${res.status}`);
    }
    return res.data;
  }

  async postComment(
    owner: string,
    repo: string,
    prNumber: number,
    body: string
  ): Promise<number> {
    const payload = JSON.stringify({ body });
    const res = await httpsRequest(
      {
        hostname: this.host,
        path: `/repos/${owner}/${repo}/issues/${prNumber}/comments`,
        method: "POST",
        headers: {
          ...this.headers(),
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload).toString(),
        },
      },
      payload
    );

    if (res.status !== 201) {
      throw new Error(`GitHub postComment ${res.status}: ${res.data}`);
    }
    const result = JSON.parse(res.data) as { id: number };
    return result.id;
  }

  async updateComment(
    owner: string,
    repo: string,
    commentId: number,
    body: string
  ): Promise<void> {
    const payload = JSON.stringify({ body });
    await httpsRequest(
      {
        hostname: this.host,
        path: `/repos/${owner}/${repo}/issues/comments/${commentId}`,
        method: "PATCH",
        headers: {
          ...this.headers(),
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload).toString(),
        },
      },
      payload
    );
  }

  async mergePR(
    owner: string,
    repo: string,
    prNumber: number
  ): Promise<boolean> {
    const payload = JSON.stringify({
      merge_method: "squash",
      commit_title: `Auto-merged by PR Monitor (AI approved)`,
    });
    const res = await httpsRequest(
      {
        hostname: this.host,
        path: `/repos/${owner}/${repo}/pulls/${prNumber}/merge`,
        method: "PUT",
        headers: {
          ...this.headers(),
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload).toString(),
        },
      },
      payload
    );
    return res.status === 200;
  }
}

interface GHPullRequest {
  number: number;
  title: string;
  user?: { login: string };
  head?: { ref: string };
  base?: { ref: string };
  html_url: string;
  draft?: boolean;
  additions?: number;
  deletions?: number;
  changed_files?: number;
  created_at: string;
  updated_at: string;
}
