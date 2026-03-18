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
exports.DashboardPanel = void 0;
const vscode = __importStar(require("vscode"));
const gitlabClient_1 = require("../api/gitlabClient");
const webviewContent_1 = require("./webviewContent");
class DashboardPanel {
    ctx;
    storage;
    pollManager;
    configManager;
    static currentPanel;
    static viewType = "prMonitor";
    panel;
    disposables = [];
    static createOrShow(ctx, storage, pollManager, configManager) {
        if (DashboardPanel.currentPanel) {
            DashboardPanel.currentPanel.panel.reveal(vscode.ViewColumn.One);
            return;
        }
        const panel = vscode.window.createWebviewPanel(DashboardPanel.viewType, "PR Monitor", vscode.ViewColumn.One, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [ctx.extensionUri],
        });
        DashboardPanel.currentPanel = new DashboardPanel(panel, ctx, storage, pollManager, configManager);
    }
    constructor(panel, ctx, storage, pollManager, configManager) {
        this.ctx = ctx;
        this.storage = storage;
        this.pollManager = pollManager;
        this.configManager = configManager;
        this.panel = panel;
        this.panel.webview.html = (0, webviewContent_1.getWebviewHtml)(this.panel.webview);
        // Listen to webview messages
        this.disposables.push(this.panel.webview.onDidReceiveMessage((msg) => void this.handleMessage(msg)));
        // Subscribe to live poll updates
        this.disposables.push(pollManager.onPrUpdate((data) => {
            this.post({
                type: "prUpdate",
                payload: data,
            });
        }));
        this.disposables.push(pollManager.onPollStatus((data) => {
            this.post({ type: "pollStatus", payload: data });
        }));
        // Storage changes → push full state
        this.disposables.push(storage.onChange((newState) => {
            this.post({ type: "stateUpdate", payload: newState });
        }));
        this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    }
    post(msg) {
        void this.panel.webview.postMessage(msg);
    }
    async handleMessage(msg) {
        switch (msg.type) {
            case "ready":
            case "requestState":
                this.post({ type: "stateUpdate", payload: this.storage.get() });
                break;
            case "getModels": {
                const models = await this.configManager.listAvailableModels();
                this.post({ type: "models", payload: { models } });
                break;
            }
            case "triggerPoll":
                void this.pollManager.pollNow();
                break;
            case "addRepo": {
                const { token, ...repoData } = msg.payload;
                const id = this.generateId();
                let projectId;
                try {
                    if (repoData.platform === "gitlab") {
                        const client = new gitlabClient_1.GitLabClient(token, repoData.host);
                        projectId = await client.resolveProjectId(repoData.owner, repoData.repo);
                    }
                    await this.configManager.setToken(repoData.platform, id, token);
                    await this.storage.upsertRepo({ ...repoData, id, projectId });
                    void this.pollManager.pollNow();
                }
                catch (err) {
                    this.post({
                        type: "error",
                        payload: { message: err.message },
                    });
                }
                break;
            }
            case "removeRepo": {
                const { id } = msg.payload;
                const repo = this.storage.get().repos.find((r) => r.id === id);
                if (repo) {
                    await this.configManager.deleteToken(repo.platform, id);
                }
                await this.storage.removeRepo(id);
                break;
            }
            case "updateRepo": {
                const { token, ...patch } = msg.payload;
                if (token) {
                    const repo = this.storage.get().repos.find((r) => r.id === patch.id);
                    if (repo) {
                        await this.configManager.setToken(repo.platform, patch.id, token);
                    }
                }
                const existing = this.storage
                    .get()
                    .repos.find((r) => r.id === patch.id);
                if (existing) {
                    await this.storage.upsertRepo({ ...existing, ...patch });
                }
                break;
            }
            case "approvePR":
                try {
                    await this.pollManager.approvePR(msg.payload.prKey);
                }
                catch (err) {
                    this.post({
                        type: "error",
                        payload: { message: err.message },
                    });
                }
                break;
            case "rejectPR":
                await this.pollManager.rejectPR(msg.payload.prKey);
                break;
            case "retryAnalysis": {
                const state = this.storage.get();
                const record = state.prRecords[msg.payload.prKey];
                if (record) {
                    await this.storage.updatePR(msg.payload.prKey, {
                        ...record,
                        status: "pending_analysis",
                        error: undefined,
                        lastUpdatedAt: new Date().toISOString(),
                    });
                    void this.pollManager.pollNow();
                }
                break;
            }
            case "updateSettings": {
                await this.storage.updateSettings(msg.payload);
                const newInterval = msg.payload.pollIntervalSeconds;
                if (newInterval) {
                    this.pollManager.restartWithNewInterval(newInterval);
                }
                break;
            }
        }
    }
    generateId() {
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
        });
    }
    dispose() {
        DashboardPanel.currentPanel = undefined;
        this.panel.dispose();
        this.disposables.forEach((d) => d.dispose());
    }
}
exports.DashboardPanel = DashboardPanel;
