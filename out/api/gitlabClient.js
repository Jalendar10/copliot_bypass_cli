"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GitLabClient = void 0;
const httpClient_1 = require("./httpClient");
class GitLabClient {
    token;
    host;
    constructor(token, host = "gitlab.com") {
        this.token = token;
        this.host = host;
    }
    headers(extra) {
        return {
            "PRIVATE-TOKEN": this.token,
            "User-Agent": "VSCode-PR-Monitor/1.0",
            ...extra,
        };
    }
    async resolveProjectId(namespace, project) {
        const slug = encodeURIComponent(`${namespace}/${project}`);
        const res = await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/api/v4/projects/${slug}`,
            method: "GET",
            headers: this.headers(),
        });
        if (res.status !== 200) {
            throw new Error(`GitLab resolveProject ${res.status}: ${res.data}`);
        }
        const data = JSON.parse(res.data);
        return data.id;
    }
    async listOpenMRs(repoId, projectId, targetBranch) {
        const res = await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/api/v4/projects/${projectId}/merge_requests?state=opened&target_branch=${encodeURIComponent(targetBranch)}&per_page=100`,
            method: "GET",
            headers: this.headers(),
        });
        if (res.status !== 200) {
            throw new Error(`GitLab listMRs ${res.status}: ${res.data}`);
        }
        const items = JSON.parse(res.data);
        return items
            .filter((mr) => !mr.draft && !mr.work_in_progress)
            .map((mr) => ({
            repoId,
            platform: "gitlab",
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
    async getDiff(projectId, mrIid) {
        const res = await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/api/v4/projects/${projectId}/merge_requests/${mrIid}/changes`,
            method: "GET",
            headers: this.headers(),
        });
        if (res.status !== 200) {
            throw new Error(`GitLab getDiff ${res.status}`);
        }
        const data = JSON.parse(res.data);
        return this.assembleDiff(data.changes ?? []);
    }
    assembleDiff(changes) {
        return changes
            .map((c) => {
            const header = `diff --git a/${c.old_path} b/${c.new_path}\n--- a/${c.old_path}\n+++ b/${c.new_path}`;
            return `${header}\n${c.diff ?? ""}`;
        })
            .join("\n");
    }
    async postNote(projectId, mrIid, body) {
        const payload = JSON.stringify({ body });
        const res = await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/api/v4/projects/${projectId}/merge_requests/${mrIid}/notes`,
            method: "POST",
            headers: {
                ...this.headers(),
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload).toString(),
            },
        }, payload);
        if (res.status !== 201) {
            throw new Error(`GitLab postNote ${res.status}: ${res.data}`);
        }
        const result = JSON.parse(res.data);
        return result.id;
    }
    async updateNote(projectId, mrIid, noteId, body) {
        const payload = JSON.stringify({ body });
        await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/api/v4/projects/${projectId}/merge_requests/${mrIid}/notes/${noteId}`,
            method: "PUT",
            headers: {
                ...this.headers(),
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(payload).toString(),
            },
        }, payload);
    }
    async mergeMR(projectId, mrIid) {
        const payload = JSON.stringify({
            squash: true,
            should_remove_source_branch: false,
        });
        const res = await (0, httpClient_1.httpsRequest)({
            hostname: this.host,
            path: `/api/v4/projects/${projectId}/merge_requests/${mrIid}/merge`,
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
exports.GitLabClient = GitLabClient;
