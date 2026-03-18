"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.PollManager = void 0;
const vscode = __importStar(require("vscode"));
const githubClient_1 = require("../api/githubClient");
const gitlabClient_1 = require("../api/gitlabClient");
class PollManager {
    storage;
    config;
    analyzer;
    timer = null;
    polling = false;
    nextPollIn = 0;
    countdownTimer = null;
    onPrUpdateEmitter = new vscode.EventEmitter();
    onPrUpdate = this.onPrUpdateEmitter.event;
    onPollStatusEmitter = new vscode.EventEmitter();
    onPollStatus = this.onPollStatusEmitter.event;
    constructor(storage, config, analyzer) {
        this.storage = storage;
        this.config = config;
        this.analyzer = analyzer;
    }
    start() {
        if (this.timer)
            return;
        void this.pollNow();
        const { pollIntervalSeconds } = this.storage.get().settings;
        this.timer = setInterval(() => void this.pollNow(), pollIntervalSeconds * 1000);
        this.startCountdown(pollIntervalSeconds);
    }
    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        if (this.countdownTimer) {
            clearInterval(this.countdownTimer);
            this.countdownTimer = null;
        }
    }
    restartWithNewInterval(seconds) {
        this.stop();
        this.timer = setInterval(() => void this.pollNow(), seconds * 1000);
        this.startCountdown(seconds);
    }
    startCountdown(total) {
        if (this.countdownTimer)
            clearInterval(this.countdownTimer);
        this.nextPollIn = total;
        this.countdownTimer = setInterval(() => {
            this.nextPollIn = Math.max(0, this.nextPollIn - 1);
            this.onPollStatusEmitter.fire({
                polling: this.polling,
                nextPollIn: this.nextPollIn,
            });
            if (this.nextPollIn === 0) {
                this.nextPollIn = total;
            }
        }, 1000);
    }
    async pollNow() {
        if (this.polling)
            return;
        this.polling = true;
        this.onPollStatusEmitter.fire({ polling: true, nextPollIn: this.nextPollIn });
        try {
            const state = this.storage.get();
            for (const repo of state.repos.filter((r) => r.enabled)) {
                await this.pollRepo(repo).catch((err) => {
                    console.error(`[PR Monitor] Poll error for ${repo.owner}/${repo.repo}:`, err);
                });
            }
            await this.storage.updateStats({ lastPollAt: new Date().toISOString() });
        }
        finally {
            this.polling = false;
            this.onPollStatusEmitter.fire({ polling: false, nextPollIn: this.nextPollIn });
        }
    }
    async pollRepo(repo) {
        const token = await this.config.getToken(repo.platform, repo.id);
        if (!token) {
            console.warn(`[PR Monitor] No token for ${repo.owner}/${repo.repo}`);
            return;
        }
        const prs = repo.platform === "github"
            ? await new githubClient_1.GitHubClient(token, repo.host).listOpenPRs(repo.id, repo.owner, repo.repo, repo.targetBranch)
            : await new gitlabClient_1.GitLabClient(token, repo.host).listOpenMRs(repo.id, repo.projectId, repo.targetBranch);
        const state = this.storage.get();
        // Mark PRs that disappeared as closed
        for (const [key, record] of Object.entries(state.prRecords)) {
            if (record.pr.repoId !== repo.id)
                continue;
            if (!prs.find((p) => p.number === record.pr.number) &&
                record.status !== "auto_merged" &&
                record.status !== "approved" &&
                record.status !== "closed") {
                const updated = {
                    ...record,
                    status: "closed",
                    lastUpdatedAt: new Date().toISOString(),
                };
                await this.storage.updatePR(key, updated);
                this.onPrUpdateEmitter.fire({ prKey: key, record: updated });
            }
        }
        // Process new/errored PRs
        for (const pr of prs) {
            const prKey = `${repo.id}:${pr.number}`;
            const existing = state.prRecords[prKey];
            // Skip if already analyzed and not in error state
            if (existing &&
                existing.status !== "error" &&
                existing.status !== "pending_analysis") {
                continue;
            }
            const now = new Date().toISOString();
            let record = existing ?? {
                pr,
                status: "pending_analysis",
                commentPosted: false,
                firstSeenAt: now,
                lastUpdatedAt: now,
            };
            // Update PR metadata
            record = { ...record, pr, status: "analyzing", lastUpdatedAt: now };
            await this.storage.updatePR(prKey, record);
            this.onPrUpdateEmitter.fire({ prKey, record });
            try {
                // Fetch diff
                const diff = await this.fetchDiff(repo, token, pr.number);
                // Analyze
                const settings = this.storage.get().settings;
                const analysis = await this.analyzer.analyze(pr, diff, settings);
                // Determine new status
                const threshold = repo.mergeThreshold ?? settings.defaultThreshold;
                const shouldAutoMerge = (repo.autoMerge || settings.mergeMode === "auto") &&
                    analysis.score >= threshold &&
                    analysis.vulnerabilities.filter((v) => v.severity === "critical" || v.severity === "high").length === 0;
                let status = shouldAutoMerge ? "auto_merged" : "awaiting_approval";
                let mergedOk = true;
                // Post comment
                let commentId = record.commentId;
                try {
                    const commentBody = this.formatComment(analysis, pr, repo);
                    commentId = record.commentPosted
                        ? await this.updateComment(repo, token, pr.number, record.commentId, commentBody).then(() => record.commentId)
                        : await this.postComment(repo, token, pr.number, commentBody);
                }
                catch (err) {
                    console.error(`[PR Monitor] Comment failed:`, err);
                }
                // Auto-merge
                if (shouldAutoMerge) {
                    mergedOk = await this.mergePR(repo, token, pr.number).catch(() => false);
                    if (!mergedOk)
                        status = "merge_failed";
                }
                record = {
                    ...record,
                    pr,
                    status,
                    analysis,
                    commentPosted: commentId !== undefined,
                    commentId,
                    error: undefined,
                    lastUpdatedAt: new Date().toISOString(),
                };
                // Update stats
                const stats = this.storage.get().stats;
                const prevScores = Object.values(this.storage.get().prRecords)
                    .filter((r) => r.analysis)
                    .map((r) => r.analysis.score);
                const allScores = [...prevScores, analysis.score];
                await this.storage.updateStats({
                    totalAnalyzed: stats.totalAnalyzed + 1,
                    totalAutoMerged: stats.totalAutoMerged + (status === "auto_merged" ? 1 : 0),
                    averageScore: allScores.reduce((a, b) => a + b, 0) / allScores.length,
                });
            }
            catch (err) {
                record = {
                    ...record,
                    status: "error",
                    error: err.message,
                    lastUpdatedAt: new Date().toISOString(),
                };
            }
            await this.storage.updatePR(prKey, record);
            this.onPrUpdateEmitter.fire({ prKey, record });
        }
    }
    async fetchDiff(repo, token, prNumber) {
        if (repo.platform === "github") {
            return new githubClient_1.GitHubClient(token, repo.host).getDiff(repo.owner, repo.repo, prNumber);
        }
        else {
            return new gitlabClient_1.GitLabClient(token, repo.host).getDiff(repo.projectId, prNumber);
        }
    }
    async postComment(repo, token, prNumber, body) {
        if (repo.platform === "github") {
            return new githubClient_1.GitHubClient(token, repo.host).postComment(repo.owner, repo.repo, prNumber, body);
        }
        else {
            return new gitlabClient_1.GitLabClient(token, repo.host).postNote(repo.projectId, prNumber, body);
        }
    }
    async updateComment(repo, token, prNumber, commentId, body) {
        if (repo.platform === "github") {
            await new githubClient_1.GitHubClient(token, repo.host).updateComment(repo.owner, repo.repo, commentId, body);
        }
        else {
            await new gitlabClient_1.GitLabClient(token, repo.host).updateNote(repo.projectId, prNumber, commentId, body);
        }
    }
    async mergePR(repo, token, prNumber) {
        if (repo.platform === "github") {
            return new githubClient_1.GitHubClient(token, repo.host).mergePR(repo.owner, repo.repo, prNumber);
        }
        else {
            return new gitlabClient_1.GitLabClient(token, repo.host).mergeMR(repo.projectId, prNumber);
        }
    }
    formatComment(analysis, pr, repo) {
        const scoreEmoji = analysis.score >= 80 ? "🟢" : analysis.score >= 60 ? "🟡" : "🔴";
        const ts = new Date(analysis.analyzedAt).toUTCString();
        let md = `## 🤖 AI Code Review\n\n`;
        md += `**Score: ${scoreEmoji} ${analysis.score}/100** | Model: \`${analysis.modelUsed}\` | *${ts}*\n\n`;
        md += `### Summary\n${analysis.summary}\n\n`;
        if (analysis.vulnerabilities.length > 0) {
            md += `### ⚠️ Vulnerabilities (${analysis.vulnerabilities.length})\n\n`;
            md += `| Severity | Description | Location |\n|----------|-------------|----------|\n`;
            for (const v of analysis.vulnerabilities) {
                md += `| \`${v.severity}\` | ${v.description} | ${v.location ?? "—"} |\n`;
            }
            md += "\n";
        }
        else {
            md += `### ✅ No Vulnerabilities Found\n\n`;
        }
        if (analysis.packageIssues.length > 0) {
            md += `### 📦 Package Issues\n`;
            for (const p of analysis.packageIssues) {
                md += `- **${p.packageName}**: ${p.issue}\n`;
            }
            md += "\n";
        }
        if (analysis.testCoverageEstimate !== null) {
            md += `### 🧪 Estimated Test Coverage: ~${analysis.testCoverageEstimate}%\n\n`;
        }
        if (analysis.suggestions.length > 0) {
            md += `### 💡 Suggestions\n`;
            analysis.suggestions.forEach((s, i) => {
                md += `${i + 1}. ${s}\n`;
            });
            md += "\n";
        }
        const mode = analysis.score >=
            (repo.mergeThreshold ?? 80)
            ? "✅ **This PR meets the auto-merge threshold.**"
            : "⏳ **This PR requires human review before merging.**";
        md += `---\n${mode}\n\n*Generated by [PR Monitor](https://github.com/jalendarreddy/github_copliot_bypass) VSCode Extension*`;
        return md;
    }
    async approvePR(prKey) {
        const state = this.storage.get();
        const record = state.prRecords[prKey];
        if (!record)
            return;
        const repo = state.repos.find((r) => r.id === record.pr.repoId);
        if (!repo)
            return;
        const token = await this.config.getToken(repo.platform, repo.id);
        if (!token)
            throw new Error("No token configured for this repo.");
        const merged = await this.mergePR(repo, token, record.pr.number);
        const updated = {
            ...record,
            status: merged ? "approved" : "merge_failed",
            lastUpdatedAt: new Date().toISOString(),
        };
        await this.storage.updatePR(prKey, updated);
        this.onPrUpdateEmitter.fire({ prKey, record: updated });
        if (merged) {
            const stats = state.stats;
            await this.storage.updateStats({ totalAutoMerged: stats.totalAutoMerged + 1 });
        }
    }
    async rejectPR(prKey) {
        const state = this.storage.get();
        const record = state.prRecords[prKey];
        if (!record)
            return;
        const updated = {
            ...record,
            status: "rejected",
            lastUpdatedAt: new Date().toISOString(),
        };
        await this.storage.updatePR(prKey, updated);
        this.onPrUpdateEmitter.fire({ prKey, record: updated });
        await this.storage.updateStats({
            totalRejected: state.stats.totalRejected + 1,
        });
    }
    isRunning() {
        return this.timer !== null;
    }
    dispose() {
        this.stop();
        this.onPrUpdateEmitter.dispose();
        this.onPollStatusEmitter.dispose();
    }
}
exports.PollManager = PollManager;
