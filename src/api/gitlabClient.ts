import type { PullRequest } from "../types/index";
import { httpsRequest } from "./httpClient";

export class GitLabClient {
  constructor(
    private token: string,
    private host = "gitlab.com"
  ) {}

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      "PRIVATE-TOKEN": this.token,
      "User-Agent": "VSCode-PR-Monitor/1.0",
      ...extra,
    };
  }

  async resolveProjectId(namespace: string, project: string): Promise<number> {
    const slug = encodeURIComponent(`${namespace}/${project}`);
    const res = await httpsRequest({
      hostname: this.host,
      path: `/api/v4/projects/${slug}`,
      method: "GET",
      headers: this.headers(),
    });

    if (res.status !== 200) {
      throw new Error(`GitLab resolveProject ${res.status}: ${res.data}`);
    }
    const data = JSON.parse(res.data) as { id: number };
    return data.id;
  }

  async listOpenMRs(
    repoId: string,
    projectId: number,
    targetBranch: string
  ): Promise<PullRequest[]> {
    const res = await httpsRequest({
      hostname: this.host,
      path: `/api/v4/projects/${projectId}/merge_requests?state=opened&target_branch=${encodeURIComponent(targetBranch)}&per_page=100`,
      method: "GET",
      headers: this.headers(),
    });

    if (res.status !== 200) {
      throw new Error(`GitLab listMRs ${res.status}: ${res.data}`);
    }

    const items = JSON.parse(res.data) as GLMergeRequest[];
    return items
      .filter((mr) => !mr.draft && !mr.work_in_progress)
      .map((mr) => ({
        repoId,
        platform: "gitlab" as const,
        number: mr.iid,
        title: mr.title,
        author: mr.author?.username ?? "unknown",
        headBranch: mr.source_branch,
        baseBranch: mr.target_branch,
        url: mr.web_url,
        isDraft: mr.draft ?? mr.work_in_progress ?? false,
        linesAdded: 0, // filled in via getDiff
        linesRemoved: 0,
        filesChanged: parseInt(mr.changes_count ?? "0", 10) || 0,
        createdAt: mr.created_at,
        updatedAt: mr.updated_at,
      }));
  }

  async getDiff(projectId: number, mrIid: number): Promise<string> {
    const res = await httpsRequest({
      hostname: this.host,
      path: `/api/v4/projects/${projectId}/merge_requests/${mrIid}/changes`,
      method: "GET",
      headers: this.headers(),
    });

    if (res.status !== 200) {
      throw new Error(`GitLab getDiff ${res.status}`);
    }

    const data = JSON.parse(res.data) as {
      changes: GLChange[];
    };
    return this.assembleDiff(data.changes ?? []);
  }

  private assembleDiff(changes: GLChange[]): string {
    return changes
      .map((c) => {
        const header = `diff --git a/${c.old_path} b/${c.new_path}\n--- a/${c.old_path}\n+++ b/${c.new_path}`;
        return `${header}\n${c.diff ?? ""}`;
      })
      .join("\n");
  }

  async postNote(
    projectId: number,
    mrIid: number,
    body: string
  ): Promise<number> {
    const payload = JSON.stringify({ body });
    const res = await httpsRequest(
      {
        hostname: this.host,
        path: `/api/v4/projects/${projectId}/merge_requests/${mrIid}/notes`,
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
      throw new Error(`GitLab postNote ${res.status}: ${res.data}`);
    }
    const result = JSON.parse(res.data) as { id: number };
    return result.id;
  }

  async updateNote(
    projectId: number,
    mrIid: number,
    noteId: number,
    body: string
  ): Promise<void> {
    const payload = JSON.stringify({ body });
    await httpsRequest(
      {
        hostname: this.host,
        path: `/api/v4/projects/${projectId}/merge_requests/${mrIid}/notes/${noteId}`,
        method: "PUT",
        headers: {
          ...this.headers(),
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload).toString(),
        },
      },
      payload
    );
  }

  async mergeMR(projectId: number, mrIid: number): Promise<boolean> {
    const payload = JSON.stringify({
      squash: true,
      should_remove_source_branch: false,
    });
    const res = await httpsRequest(
      {
        hostname: this.host,
        path: `/api/v4/projects/${projectId}/merge_requests/${mrIid}/merge`,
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

interface GLMergeRequest {
  iid: number;
  title: string;
  author?: { username: string };
  source_branch: string;
  target_branch: string;
  web_url: string;
  draft?: boolean;
  work_in_progress?: boolean;
  changes_count?: string;
  created_at: string;
  updated_at: string;
}

interface GLChange {
  old_path: string;
  new_path: string;
  diff?: string;
}
