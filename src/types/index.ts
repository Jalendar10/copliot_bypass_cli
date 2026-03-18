export type Platform = "github" | "gitlab";

export interface RepoConfig {
  id: string;
  platform: Platform;
  host: string; // e.g. "api.github.com" or "gitlab.com"
  owner: string;
  repo: string;
  projectId?: number; // GitLab numeric ID
  targetBranch: string;
  autoMerge: boolean;
  mergeThreshold: number; // 0-100
  enabled: boolean;
}

export interface PullRequest {
  repoId: string;
  platform: Platform;
  number: number;
  title: string;
  author: string;
  headBranch: string;
  baseBranch: string;
  url: string;
  isDraft: boolean;
  linesAdded: number;
  linesRemoved: number;
  filesChanged: number;
  createdAt: string;
  updatedAt: string;
}

export interface Vulnerability {
  severity: "critical" | "high" | "medium" | "low" | "info";
  description: string;
  location?: string;
}

export interface PackageIssue {
  packageName: string;
  issue: string;
  severity?: "critical" | "high" | "medium" | "low";
}

export interface Analysis {
  score: number;
  summary: string;
  vulnerabilities: Vulnerability[];
  packageIssues: PackageIssue[];
  testCoverageEstimate: number | null;
  suggestions: string[];
  rawResponse: string;
  analyzedAt: string;
  modelUsed: string;
}

export type PRStatus =
  | "pending_analysis"
  | "analyzing"
  | "awaiting_approval"
  | "auto_merged"
  | "approved"
  | "rejected"
  | "merge_failed"
  | "closed"
  | "error";

export interface PRRecord {
  pr: PullRequest;
  status: PRStatus;
  analysis?: Analysis;
  commentPosted: boolean;
  commentId?: number;
  error?: string;
  firstSeenAt: string;
  lastUpdatedAt: string;
}

export interface AppSettings {
  selectedModel: string;
  pollIntervalSeconds: number;
  mergeMode: "auto" | "manual" | "threshold";
  defaultThreshold: number;
  maxDiffLines: number;
}

export interface Stats {
  totalAnalyzed: number;
  totalAutoMerged: number;
  totalRejected: number;
  averageScore: number;
  lastPollAt: string | null;
}

export interface AppState {
  repos: RepoConfig[];
  prRecords: Record<string, PRRecord>;
  settings: AppSettings;
  stats: Stats;
}

// Messages: webview → extension
export type WebviewMessage =
  | { type: "ready" }
  | { type: "requestState" }
  | { type: "getModels" }
  | { type: "triggerPoll" }
  | {
      type: "addRepo";
      payload: Omit<RepoConfig, "id" | "projectId"> & { token: string };
    }
  | { type: "removeRepo"; payload: { id: string } }
  | {
      type: "updateRepo";
      payload: Partial<RepoConfig> & { id: string; token?: string };
    }
  | { type: "approvePR"; payload: { prKey: string } }
  | { type: "rejectPR"; payload: { prKey: string } }
  | { type: "retryAnalysis"; payload: { prKey: string } }
  | { type: "updateSettings"; payload: Partial<AppSettings> };

// Messages: extension → webview
export type ExtensionMessage =
  | { type: "stateUpdate"; payload: AppState }
  | { type: "prUpdate"; payload: { prKey: string; record: PRRecord } }
  | { type: "pollStatus"; payload: { polling: boolean; nextPollIn: number } }
  | { type: "models"; payload: { models: string[] } }
  | { type: "error"; payload: { message: string } };
