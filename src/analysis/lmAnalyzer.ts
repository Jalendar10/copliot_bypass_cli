import * as vscode from "vscode";
import type { Analysis, PullRequest, AppSettings } from "../types/index";

export class LmAnalyzer {
  constructor(private modelId: string) {}

  async analyze(
    pr: PullRequest,
    diff: string,
    settings: AppSettings
  ): Promise<Analysis> {
    const model = await this.selectModel();
    const truncatedDiff = this.truncateDiff(diff, settings.maxDiffLines);
    const messages = this.buildMessages(pr, truncatedDiff);

    let rawResponse = "";
    try {
      const tokenSource = new vscode.CancellationTokenSource();
      const response = await model.sendRequest(
        messages,
        {},
        tokenSource.token
      );
      for await (const chunk of response.text) {
        rawResponse += chunk;
      }
    } catch (err: unknown) {
      throw new Error(`LM request failed: ${(err as Error).message}`);
    }

    return this.parseResponse(rawResponse, pr, `${model.vendor}/${model.family}`);
  }

  private async selectModel(): Promise<vscode.LanguageModelChat> {
    let models: vscode.LanguageModelChat[] = [];

    if (this.modelId) {
      const parts = this.modelId.split("/");
      const selector: vscode.LanguageModelChatSelector =
        parts.length === 2
          ? { vendor: parts[0], family: parts[1] }
          : { family: this.modelId };
      models = await vscode.lm.selectChatModels(selector);
    }

    if (models.length === 0) {
      models = await vscode.lm.selectChatModels();
    }

    if (models.length === 0) {
      throw new Error(
        "No Copilot models available. Ensure GitHub Copilot is installed and signed in."
      );
    }
    return models[0];
  }

  private buildMessages(
    pr: PullRequest,
    diff: string
  ): vscode.LanguageModelChatMessage[] {
    const systemPrompt =
      "[System]: You are a senior software engineer performing automated code review for a CI/CD pipeline. " +
      "Analyze the provided git diff and return ONLY valid JSON — no markdown, no code fences, no prose.";

    const userPrompt =
      "Analyze this pull request diff and return a JSON object with exactly these fields:\n\n" +
      '{\n  "score": <integer 0-100>,\n  "summary": "<2-4 sentence summary of what this PR does>",\n' +
      '  "vulnerabilities": [\n    { "severity": "<critical|high|medium|low|info>", "description": "<text>", "location": "<file:line or null>" }\n  ],\n' +
      '  "packageIssues": [\n    { "packageName": "<name>", "issue": "<description>", "severity": "<critical|high|medium|low>" }\n  ],\n' +
      '  "testCoverageEstimate": <integer 0-100 or null if indeterminate>,\n' +
      '  "suggestions": ["<actionable suggestion>", ...]\n}\n\n' +
      "Score guide: 90-100=excellent/production-ready, 70-89=good/minor issues, " +
      "50-69=fair/needs work, 30-49=poor/significant issues, 0-29=critical problems\n\n" +
      `PR Title: ${pr.title}\n` +
      `Author: ${pr.author}\n` +
      `Target Branch: ${pr.baseBranch}\n` +
      `Lines Added: ${pr.linesAdded}  Lines Removed: ${pr.linesRemoved}  Files Changed: ${pr.filesChanged}\n\n` +
      `DIFF:\n${diff}`;

    return [
      vscode.LanguageModelChatMessage.User(systemPrompt),
      vscode.LanguageModelChatMessage.User(userPrompt),
    ];
  }

  private truncateDiff(diff: string, maxLines: number): string {
    const lines = diff.split("\n");
    if (lines.length <= maxLines) return diff;

    const keep = Math.floor(maxLines * 0.5);
    const omitted = lines.length - maxLines;
    return [
      ...lines.slice(0, keep),
      ``,
      `... [${omitted} lines omitted — diff too large] ...`,
      ``,
      ...lines.slice(lines.length - keep),
    ].join("\n");
  }

  private parseResponse(
    raw: string,
    pr: PullRequest,
    modelUsed: string
  ): Analysis {
    const base: Analysis = {
      score: 0,
      summary: "Analysis failed — could not parse AI response.",
      vulnerabilities: [],
      packageIssues: [],
      testCoverageEstimate: null,
      suggestions: [],
      rawResponse: raw,
      analyzedAt: new Date().toISOString(),
      modelUsed,
    };

    // Strip markdown fences if present
    let text = raw.trim();
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) text = fence[1].trim();

    // Extract JSON object
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return base;

    try {
      const parsed = JSON.parse(match[0]) as Partial<Analysis> & {
        score?: number;
        summary?: string;
      };
      return {
        score: typeof parsed.score === "number" ? Math.max(0, Math.min(100, parsed.score)) : 0,
        summary: parsed.summary ?? `Analysis of PR #${pr.number}: ${pr.title}`,
        vulnerabilities: Array.isArray(parsed.vulnerabilities)
          ? parsed.vulnerabilities
          : [],
        packageIssues: Array.isArray(parsed.packageIssues)
          ? parsed.packageIssues
          : [],
        testCoverageEstimate:
          typeof parsed.testCoverageEstimate === "number"
            ? parsed.testCoverageEstimate
            : null,
        suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
        rawResponse: raw,
        analyzedAt: new Date().toISOString(),
        modelUsed,
      };
    } catch {
      return base;
    }
  }
}
