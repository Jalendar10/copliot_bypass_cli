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
exports.StorageManager = void 0;
const vscode = __importStar(require("vscode"));
const STORAGE_KEY = "pr-monitor.state";
const MAX_PR_RECORDS = 200;
const DEFAULT_SETTINGS = {
    selectedModel: "",
    pollIntervalSeconds: 60,
    mergeMode: "threshold",
    defaultThreshold: 80,
    maxDiffLines: 2000,
};
const DEFAULT_STATS = {
    totalAnalyzed: 0,
    totalAutoMerged: 0,
    totalRejected: 0,
    averageScore: 0,
    lastPollAt: null,
};
const DEFAULT_STATE = {
    repos: [],
    prRecords: {},
    settings: DEFAULT_SETTINGS,
    stats: DEFAULT_STATS,
};
class StorageManager {
    ctx;
    onChangeEmitter = new vscode.EventEmitter();
    onChange = this.onChangeEmitter.event;
    constructor(ctx) {
        this.ctx = ctx;
    }
    get() {
        const stored = this.ctx.globalState.get(STORAGE_KEY, {});
        return {
            repos: stored.repos ?? [],
            prRecords: stored.prRecords ?? {},
            settings: { ...DEFAULT_SETTINGS, ...(stored.settings ?? {}) },
            stats: { ...DEFAULT_STATS, ...(stored.stats ?? {}) },
        };
    }
    async save(state) {
        // Cap PR records to prevent unbounded growth
        const keys = Object.keys(state.prRecords);
        if (keys.length > MAX_PR_RECORDS) {
            const sorted = keys.sort((a, b) => new Date(state.prRecords[a].firstSeenAt).getTime() -
                new Date(state.prRecords[b].firstSeenAt).getTime());
            const toDelete = sorted.slice(0, keys.length - MAX_PR_RECORDS);
            const trimmed = { ...state.prRecords };
            toDelete.forEach((k) => delete trimmed[k]);
            state = { ...state, prRecords: trimmed };
        }
        await this.ctx.globalState.update(STORAGE_KEY, state);
        this.onChangeEmitter.fire(state);
    }
    async upsertRepo(repo) {
        const state = this.get();
        const idx = state.repos.findIndex((r) => r.id === repo.id);
        const repos = idx >= 0
            ? state.repos.map((r) => (r.id === repo.id ? repo : r))
            : [...state.repos, repo];
        await this.save({ ...state, repos });
    }
    async removeRepo(id) {
        const state = this.get();
        const repos = state.repos.filter((r) => r.id !== id);
        // Remove associated PR records
        const prRecords = {};
        for (const [k, v] of Object.entries(state.prRecords)) {
            if (v.pr.repoId !== id)
                prRecords[k] = v;
        }
        await this.save({ ...state, repos, prRecords });
    }
    async updatePR(prKey, record) {
        const state = this.get();
        await this.save({
            ...state,
            prRecords: { ...state.prRecords, [prKey]: record },
        });
    }
    async updateSettings(patch) {
        const state = this.get();
        await this.save({
            ...state,
            settings: { ...state.settings, ...patch },
        });
    }
    async updateStats(patch) {
        const state = this.get();
        await this.save({
            ...state,
            stats: { ...state.stats, ...patch },
        });
    }
    dispose() {
        this.onChangeEmitter.dispose();
    }
}
exports.StorageManager = StorageManager;
