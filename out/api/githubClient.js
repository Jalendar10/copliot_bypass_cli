"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GitHubClient = void 0;
const httpClient_1 = require("./httpClient");
class GitHubClient {
    token;
    host;
    constructor(token, host = "api.github.com") {
        this.token = token;
        this.host = host;
    }
    headers(extra) {
        return {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "VSCode-PR-Monitor/1.0",
            ...extra,
        };
    }
    async listOpenPRs(repoId, owner, repo, baseBranch) {
        const res = await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/repos/${owner}/${repo}/pulls?state=open&base=${encodeURIComponent(baseBranch)}&per_page=100`,
            method: "GET",
            headers: this.headers(),
        });
        if (res.status !== 200) {
            throw new Error(`GitHub listPRs ${res.status}: ${res.data}`);
        }
        const items = JSON.parse(res.data);
        return items
            .filter((pr) => !pr.draft)
            .map((pr) => ({
            repoId,
            platform: "github",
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
    async getDiff(owner, repo, prNumber) {
        const res = await (0, httpClient_1.httpsRequest)({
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
    async postComment(owner, repo, prNumber, body) {
        const payload = JSON.stringify({ body });
        const res = await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/repos/${owner}/${repo}/issues/${prNumber}/comments`,
            method: "POST",
            headers: {
                ...this.headers(),
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload).toString(),
            },
        }, payload);
        if (res.status !== 201) {
            throw new Error(`GitHub postComment ${res.status}: ${res.data}`);
        }
        const result = JSON.parse(res.data);
        return result.id;
    }
    async updateComment(owner, repo, commentId, body) {
        const payload = JSON.stringify({ body });
        await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/repos/${owner}/${repo}/issues/comments/${commentId}`,
            method: "PATCH",
            headers: {
                ...this.headers(),
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload).toString(),
            },
        }, payload);
    }
    async mergePR(owner, repo, prNumber) {
        const payload = JSON.stringify({
            merge_method: "squash",
            commit_title: `Auto-merged by PR Monitor (AI approved)`,
        });
        const res = await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/repos/${owner}/${repo}/pulls/${prNumber}/merge`,
            method: "PUT",
            headers: {
                ...this.headers(),
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload).toString(),
            },
        }, payload);
        return res.status === 200;
    }
}
exports.GitHubClient = GitHubClient;
