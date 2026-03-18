import * as vscode from "vscode";
import { ApiServer, ServerCallbacks } from "./server";
import { StorageManager } from "./storage/storageManager";
import { ConfigManager } from "./config/configManager";
import { LmAnalyzer } from "./analysis/lmAnalyzer";
import { PollManager } from "./monitor/pollManager";
import { DashboardPanel } from "./webview/dashboardPanel";

let apiServer: ApiServer | null = null;
let statusBarItem: vscode.StatusBarItem;
let pollManager: PollManager | null = null;

function getServerConfig(): { host: string; port: number; autoStart: boolean } {
  const cfg = vscode.workspace.getConfiguration("copilotLmApi");
  return {
    host: cfg.get<string>("host", "127.0.0.1"),
    port: cfg.get<number>("port", 3100),
    autoStart: cfg.get<boolean>("autoStart", true),
  };
}

function makeCallbacks(context: vscode.ExtensionContext): ServerCallbacks {
  return {
    getSettings() {
      const cfg = vscode.workspace.getConfiguration();
      return {
        port: cfg.get<number>("copilotLmApi.port", 3100),
        host: cfg.get<string>("copilotLmApi.host", "127.0.0.1"),
        autoStart: cfg.get<boolean>("copilotLmApi.autoStart", true),
        selectedModel: cfg.get<string>("prMonitor.selectedModel", ""),
      };
    },
    async saveSettings(patch) {
      const cfg = vscode.workspace.getConfiguration();
      const target = vscode.ConfigurationTarget.Global;
      if (patch.port !== undefined)         { await cfg.update("copilotLmApi.port",         patch.port,         target); }
      if (patch.host !== undefined)         { await cfg.update("copilotLmApi.host",         patch.host,         target); }
      if (patch.autoStart !== undefined)    { await cfg.update("copilotLmApi.autoStart",    patch.autoStart,    target); }
      if (patch.selectedModel !== undefined){ await cfg.update("prMonitor.selectedModel",   patch.selectedModel, target); }
    },
    stopServer() {
      stopServer();
    },
    async restartServer(port, host) {
      stopServer();
      apiServer = new ApiServer();
      apiServer.setCallbacks(makeCallbacks(context));
      try {
        await apiServer.start(host, port);
        const url = `http://${host === "0.0.0.0" ? "localhost" : host}:${port}`;
        updateStatusBar(true, url);
      } catch (err: unknown) {
        apiServer = null;
        updateStatusBar(false);
        vscode.window.showErrorMessage(`Copilot LM API failed to restart: ${(err as Error).message}`);
      }
    },
  };
}

async function startServer(context: vscode.ExtensionContext): Promise<void> {
  if (apiServer?.isRunning()) return;
  const { host, port } = getServerConfig();
  apiServer = new ApiServer();
  apiServer.setCallbacks(makeCallbacks(context));
  try {
    await apiServer.start(host, port);
    const url = `http://${host === "0.0.0.0" ? "localhost" : host}:${port}`;
    updateStatusBar(true, url);
  } catch (err: unknown) {
    apiServer = null;
    updateStatusBar(false);
    vscode.window.showErrorMessage(`Copilot LM API failed to start: ${(err as Error).message}`);
  }
}

function stopServer(): void {
  apiServer?.stop();
  apiServer = null;
  updateStatusBar(false);
}

function updateStatusBar(running: boolean, url?: string): void {
  if (running && url) {
    statusBarItem.text = `$(broadcast) Copilot API: ${url}`;
    statusBarItem.tooltip = "Copilot LM API running. Click to stop.";
    statusBarItem.command = "copilot-lm-api.stopServer";
  } else {
    statusBarItem.text = `$(circle-slash) Copilot API: stopped`;
    statusBarItem.tooltip = "Click to start Copilot LM API server";
    statusBarItem.command = "copilot-lm-api.startServer";
    statusBarItem.color = undefined;
  }
  statusBarItem.show();
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  console.log("[PR Monitor] Activating...");

  // ── LM API server (existing) ──────────────────────────────────────────
  statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right, 100
  );
  context.subscriptions.push(statusBarItem);
  updateStatusBar(false);

  context.subscriptions.push(
    vscode.commands.registerCommand("copilot-lm-api.startServer", () =>
      startServer(context)
    ),
    vscode.commands.registerCommand("copilot-lm-api.stopServer", () =>
      stopServer()
    ),
    vscode.commands.registerCommand("copilot-lm-api.showStatus", async () => {
      const { host, port } = getServerConfig();
      const url = `http://${host === "0.0.0.0" ? "localhost" : host}:${port}`;
      const running = apiServer?.isRunning() ?? false;
      const choice = await vscode.window.showInformationMessage(
        running ? `Server RUNNING at ${url}` : "Server STOPPED",
        running ? "Stop" : "Start"
      );
      if (choice === "Start") await startServer(context);
      else if (choice === "Stop") stopServer();
    })
  );

  if (getServerConfig().autoStart) {
    setTimeout(() => void startServer(context), 2000);
  }

  // ── PR Monitor ───────────────────────────────────────────────────────
  const storage = new StorageManager(context);
  const configManager = new ConfigManager(context);
  const settings = storage.get().settings;
  const analyzer = new LmAnalyzer(settings.selectedModel);
  pollManager = new PollManager(storage, configManager, analyzer);

  context.subscriptions.push(
    vscode.commands.registerCommand("pr-monitor.openDashboard", () => {
      DashboardPanel.createOrShow(context, storage, pollManager!, configManager);
    }),
    vscode.commands.registerCommand("pr-monitor.pollNow", () => {
      void pollManager!.pollNow();
    })
  );

  // Open dashboard on startup if repos are configured
  const { repos } = storage.get();
  if (repos.length > 0) {
    DashboardPanel.createOrShow(context, storage, pollManager, configManager);
  }

  // Start polling (with a small delay to let Copilot initialize)
  setTimeout(() => pollManager!.start(), 3000);

  console.log("[PR Monitor] Activated.");
}

export function deactivate(): void {
  stopServer();
  pollManager?.dispose();
}
