import * as vscode from "vscode";
import type { AppState, AppSettings, PRRecord, RepoConfig, Stats } from "../types/index";

const STORAGE_KEY = "pr-monitor.state";
const MAX_PR_RECORDS = 200;

const DEFAULT_SETTINGS: AppSettings = {
  selectedModel: "",
  pollIntervalSeconds: 60,
  mergeMode: "threshold",
  defaultThreshold: 80,
  maxDiffLines: 2000,
};

const DEFAULT_STATS: Stats = {
  totalAnalyzed: 0,
  totalAutoMerged: 0,
  totalRejected: 0,
  averageScore: 0,
  lastPollAt: null,
};

const DEFAULT_STATE: AppState = {
  repos: [],
  prRecords: {},
  settings: DEFAULT_SETTINGS,
  stats: DEFAULT_STATS,
};

export class StorageManager {
  private readonly onChangeEmitter = new vscode.EventEmitter<AppState>();
  readonly onChange = this.onChangeEmitter.event;

  constructor(private ctx: vscode.ExtensionContext) {}

  get(): AppState {
    const stored = this.ctx.globalState.get<Partial<AppState>>(STORAGE_KEY, {});
    return {
      repos: stored.repos ?? [],
      prRecords: stored.prRecords ?? {},
      settings: { ...DEFAULT_SETTINGS, ...(stored.settings ?? {}) },
      stats: { ...DEFAULT_STATS, ...(stored.stats ?? {}) },
    };
  }

  private async save(state: AppState): Promise<void> {
    // Cap PR records to prevent unbounded growth
    const keys = Object.keys(state.prRecords);
    if (keys.length > MAX_PR_RECORDS) {
      const sorted = keys.sort(
        (a, b) =>
          new Date(state.prRecords[a].firstSeenAt).getTime() -
          new Date(state.prRecords[b].firstSeenAt).getTime()
      );
      const toDelete = sorted.slice(0, keys.length - MAX_PR_RECORDS);
      const trimmed = { ...state.prRecords };
      toDelete.forEach((k) => delete trimmed[k]);
      state = { ...state, prRecords: trimmed };
    }
    await this.ctx.globalState.update(STORAGE_KEY, state);
    this.onChangeEmitter.fire(state);
  }

  async upsertRepo(repo: RepoConfig): Promise<void> {
    const state = this.get();
    const idx = state.repos.findIndex((r) => r.id === repo.id);
    const repos =
      idx >= 0
        ? state.repos.map((r) => (r.id === repo.id ? repo : r))
        : [...state.repos, repo];
    await this.save({ ...state, repos });
  }

  async removeRepo(id: string): Promise<void> {
    const state = this.get();
    const repos = state.repos.filter((r) => r.id !== id);
    // Remove associated PR records
    const prRecords: Record<string, PRRecord> = {};
    for (const [k, v] of Object.entries(state.prRecords)) {
      if (v.pr.repoId !== id) prRecords[k] = v;
    }
    await this.save({ ...state, repos, prRecords });
  }

  async updatePR(prKey: string, record: PRRecord): Promise<void> {
    const state = this.get();
    await this.save({
      ...state,
      prRecords: { ...state.prRecords, [prKey]: record },
    });
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<void> {
    const state = this.get();
    await this.save({
      ...state,
      settings: { ...state.settings, ...patch },
    });
  }

  async updateStats(patch: Partial<Stats>): Promise<void> {
    const state = this.get();
    await this.save({
      ...state,
      stats: { ...state.stats, ...patch },
    });
  }

  dispose(): void {
    this.onChangeEmitter.dispose();
  }
}
