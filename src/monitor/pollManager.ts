import * as vscode from "vscode";
import type { PRRecord, RepoConfig, PRStatus } from "../types/index";
import type { StorageManager } from "../storage/storageManager";
import type { ConfigManager } from "../config/configManager";
import type { LmAnalyzer } from "../analysis/lmAnalyzer";
import { GitHubClient } from "../api/githubClient";
import { GitLabClient } from "../api/gitlabClient";

export class PollManager {
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private nextPollIn = 0;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;

  private readonly onPrUpdateEmitter = new vscode.EventEmitter<{
    prKey: string;
    record: PRRecord;
  }>();
  readonly onPrUpdate = this.onPrUpdateEmitter.event;

  private readonly onPollStatusEmitter = new vscode.EventEmitter<{
    polling: boolean;
    nextPollIn: number;
  }>();
  readonly onPollStatus = this.onPollStatusEmitter.event;

  constructor(
    private storage: StorageManager,
    private config: ConfigManager,
    private analyzer: LmAnalyzer
  ) {}

  start(): void {
    if (this.timer) return;
    void this.pollNow();
    const { pollIntervalSeconds } = this.storage.get().settings;
    this.timer = setInterval(() => void this.pollNow(), pollIntervalSeconds * 1000);
    this.startCountdown(pollIntervalSeconds);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  }

  restartWithNewInterval(seconds: number): void {
    this.stop();
    this.timer = setInterval(() => void this.pollNow(), seconds * 1000);
    this.startCountdown(seconds);
  }

  private startCountdown(total: number): void {
    if (this.countdownTimer) clearInterval(this.countdownTimer);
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

  async pollNow(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    this.onPollStatusEmitter.fire({ polling: true, nextPollIn: this.nextPollIn });

    try {
      const state = this.storage.get();
      for (const repo of state.repos.filter((r) => r.enabled)) {
        await this.pollRepo(repo).catch((err: unknown) => {
          console.error(`[PR Monitor] Poll error for ${repo.owner}/${repo.repo}:`, err);
        });
      }
      await this.storage.updateStats({ lastPollAt: new Date().toISOString() });
    } finally {
      this.polling = false;
      this.onPollStatusEmitter.fire({ polling: false, nextPollIn: this.nextPollIn });
    }
  }

  private async pollRepo(repo: RepoConfig): Promise<void> {
    const token = await this.config.getToken(repo.platform, repo.id);
    if (!token) {
      console.warn(`[PR Monitor] No token for ${repo.owner}/${repo.repo}`);
      return;
    }

    const prs =
      repo.platform === "github"
        ? await new GitHubClient(token, repo.host).listOpenPRs(
            repo.id,
            repo.owner,
            repo.repo,
            repo.targetBranch
          )
        : await new GitLabClient(token, repo.host).listOpenMRs(
            repo.id,
            repo.projectId!,
            repo.targetBranch
          );

    const state = this.storage.get();

    // Mark PRs that disappeared as closed
    for (const [key, record] of Object.entries(state.prRecords)) {
      if (record.pr.repoId !== repo.id) continue;
      if (
        !prs.find((p) => p.number === record.pr.number) &&
        record.status !== "auto_merged" &&
        record.status !== "approved" &&
        record.status !== "closed"
      ) {
        const updated: PRRecord = {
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
      if (
        existing &&
        existing.status !== "error" &&
        existing.status !== "pending_analysis"
      ) {
        continue;
      }

      const now = new Date().toISOString();
      let record: PRRecord = existing ?? {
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
        const shouldAutoMerge =
          (repo.autoMerge || settings.mergeMode === "auto") &&
          analysis.score >= threshold &&
          analysis.vulnerabilities.filter(
            (v) => v.severity === "critical" || v.severity === "high"
          ).length === 0;

        let status: PRStatus = shouldAutoMerge ? "auto_merged" : "awaiting_approval";
        let mergedOk = true;

        // Post comment
        let commentId = record.commentId;
        try {
          const commentBody = this.formatComment(analysis, pr, repo);
          commentId = record.commentPosted
            ? await this.updateComment(repo, token, pr.number, record.commentId!, commentBody).then(() => record.commentId!)
            : await this.postComment(repo, token, pr.number, commentBody);
        } catch (err: unknown) {
          console.error(`[PR Monitor] Comment failed:`, err);
        }

        // Auto-merge
        if (shouldAutoMerge) {
          mergedOk = await this.mergePR(repo, token, pr.number).catch(() => false);
          if (!mergedOk) status = "merge_failed";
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
          .map((r) => r.analysis!.score);
        const allScores = [...prevScores, analysis.score];
        await this.storage.updateStats({
          totalAnalyzed: stats.totalAnalyzed + 1,
          totalAutoMerged: stats.totalAutoMerged + (status === "auto_merged" ? 1 : 0),
          averageScore: allScores.reduce((a, b) => a + b, 0) / allScores.length,
        });
      } catch (err: unknown) {
        record = {
          ...record,
          status: "error",
          error: (err as Error).message,
          lastUpdatedAt: new Date().toISOString(),
        };
      }

      await this.storage.updatePR(prKey, record);
      this.onPrUpdateEmitter.fire({ prKey, record });
    }
  }

  private async fetchDiff(
    repo: RepoConfig,
    token: string,
    prNumber: number
  ): Promise<string> {
    if (repo.platform === "github") {
      return new GitHubClient(token, repo.host).getDiff(
        repo.owner,
        repo.repo,
        prNumber
      );
    } else {
      return new GitLabClient(token, repo.host).getDiff(
        repo.projectId!,
        prNumber
      );
    }
  }

  private async postComment(
    repo: RepoConfig,
    token: string,
    prNumber: number,
    body: string
  ): Promise<number> {
    if (repo.platform === "github") {
      return new GitHubClient(token, repo.host).postComment(
        repo.owner,
        repo.repo,
        prNumber,
        body
      );
    } else {
      return new GitLabClient(token, repo.host).postNote(
        repo.projectId!,
        prNumber,
        body
      );
    }
  }

  private async updateComment(
    repo: RepoConfig,
    token: string,
    prNumber: number,
    commentId: number,
    body: string
  ): Promise<void> {
    if (repo.platform === "github") {
      await new GitHubClient(token, repo.host).updateComment(
        repo.owner,
        repo.repo,
        commentId,
        body
      );
    } else {
      await new GitLabClient(token, repo.host).updateNote(
        repo.projectId!,
        prNumber,
        commentId,
        body
      );
    }
  }

  private async mergePR(
    repo: RepoConfig,
    token: string,
    prNumber: number
  ): Promise<boolean> {
    if (repo.platform === "github") {
      return new GitHubClient(token, repo.host).mergePR(
        repo.owner,
        repo.repo,
        prNumber
      );
    } else {
      return new GitLabClient(token, repo.host).mergeMR(
        repo.projectId!,
        prNumber
      );
    }
  }

  private formatComment(
    analysis: { score: number; summary: string; vulnerabilities: Array<{ severity: string; description: string; location?: string }>; packageIssues: Array<{ packageName: string; issue: string }>; testCoverageEstimate: number | null; suggestions: string[]; modelUsed: string; analyzedAt: string },
    pr: { title: string; author: string; headBranch: string; baseBranch: string },
    repo: RepoConfig
  ): string {
    const scoreEmoji =
      analysis.score >= 80 ? "🟢" : analysis.score >= 60 ? "🟡" : "🔴";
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
    } else {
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

    const mode =
      analysis.score >=
      (repo.mergeThreshold ?? 80)
        ? "✅ **This PR meets the auto-merge threshold.**"
        : "⏳ **This PR requires human review before merging.**";
    md += `---\n${mode}\n\n*Generated by [PR Monitor](https://github.com/jalendarreddy/github_copliot_bypass) VSCode Extension*`;
    return md;
  }

  async approvePR(prKey: string): Promise<void> {
    const state = this.storage.get();
    const record = state.prRecords[prKey];
    if (!record) return;

    const repo = state.repos.find((r) => r.id === record.pr.repoId);
    if (!repo) return;

    const token = await this.config.getToken(repo.platform, repo.id);
    if (!token) throw new Error("No token configured for this repo.");

    const merged = await this.mergePR(repo, token, record.pr.number);
    const updated: PRRecord = {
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

  async rejectPR(prKey: string): Promise<void> {
    const state = this.storage.get();
    const record = state.prRecords[prKey];
    if (!record) return;

    const updated: PRRecord = {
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

  isRunning(): boolean {
    return this.timer !== null;
  }

  dispose(): void {
    this.stop();
    this.onPrUpdateEmitter.dispose();
    this.onPollStatusEmitter.dispose();
  }
}
