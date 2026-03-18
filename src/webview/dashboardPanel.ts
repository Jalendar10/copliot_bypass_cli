import * as vscode from "vscode";
import type {
  WebviewMessage,
  ExtensionMessage,
  AppState,
} from "../types/index";
import type { StorageManager } from "../storage/storageManager";
import type { ConfigManager } from "../config/configManager";
import type { PollManager } from "../monitor/pollManager";
import { GitLabClient } from "../api/gitlabClient";
import { getWebviewHtml } from "./webviewContent";

export class DashboardPanel {
  static currentPanel: DashboardPanel | undefined;
  private static readonly viewType = "prMonitor";

  private readonly panel: vscode.WebviewPanel;
  private readonly disposables: vscode.Disposable[] = [];

  static createOrShow(
    ctx: vscode.ExtensionContext,
    storage: StorageManager,
    pollManager: PollManager,
    configManager: ConfigManager
  ): void {
    if (DashboardPanel.currentPanel) {
      DashboardPanel.currentPanel.panel.reveal(vscode.ViewColumn.One);
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      DashboardPanel.viewType,
      "PR Monitor",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [ctx.extensionUri],
      }
    );
    DashboardPanel.currentPanel = new DashboardPanel(
      panel,
      ctx,
      storage,
      pollManager,
      configManager
    );
  }

  private constructor(
    panel: vscode.WebviewPanel,
    private ctx: vscode.ExtensionContext,
    private storage: StorageManager,
    private pollManager: PollManager,
    private configManager: ConfigManager
  ) {
    this.panel = panel;
    this.panel.webview.html = getWebviewHtml(this.panel.webview);

    // Listen to webview messages
    this.disposables.push(
      this.panel.webview.onDidReceiveMessage(
        (msg: WebviewMessage) => void this.handleMessage(msg)
      )
    );

    // Subscribe to live poll updates
    this.disposables.push(
      pollManager.onPrUpdate((data) => {
        this.post({
          type: "prUpdate",
          payload: data,
        });
      })
    );

    this.disposables.push(
      pollManager.onPollStatus((data) => {
        this.post({ type: "pollStatus", payload: data });
      })
    );

    // Storage changes → push full state
    this.disposables.push(
      storage.onChange((newState) => {
        this.post({ type: "stateUpdate", payload: newState });
      })
    );

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
  }

  private post(msg: ExtensionMessage): void {
    void this.panel.webview.postMessage(msg);
  }

  private async handleMessage(msg: WebviewMessage): Promise<void> {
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
        let projectId: number | undefined;

        try {
          if (repoData.platform === "gitlab") {
            const client = new GitLabClient(token, repoData.host);
            projectId = await client.resolveProjectId(
              repoData.owner,
              repoData.repo
            );
          }

          await this.configManager.setToken(repoData.platform, id, token);
          await this.storage.upsertRepo({ ...repoData, id, projectId });
          void this.pollManager.pollNow();
        } catch (err: unknown) {
          this.post({
            type: "error",
            payload: { message: (err as Error).message },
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
        } catch (err: unknown) {
          this.post({
            type: "error",
            payload: { message: (err as Error).message },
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

  private generateId(): string {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  dispose(): void {
    DashboardPanel.currentPanel = undefined;
    this.panel.dispose();
    this.disposables.forEach((d) => d.dispose());
  }
}
