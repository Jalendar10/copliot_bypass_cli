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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const server_1 = require("./server");
const storageManager_1 = require("./storage/storageManager");
const configManager_1 = require("./config/configManager");
const lmAnalyzer_1 = require("./analysis/lmAnalyzer");
const pollManager_1 = require("./monitor/pollManager");
const dashboardPanel_1 = require("./webview/dashboardPanel");
let apiServer = null;
let statusBarItem;
let pollManager = null;
function getServerConfig() {
    const cfg = vscode.workspace.getConfiguration("copilotLmApi");
    return {
        host: cfg.get("host", "127.0.0.1"),
        port: cfg.get("port", 3100),
        autoStart: cfg.get("autoStart", true),
    };
}
function makeCallbacks(context) {
    return {
        getSettings() {
            const cfg = vscode.workspace.getConfiguration();
            return {
                port: cfg.get("copilotLmApi.port", 3100),
                host: cfg.get("copilotLmApi.host", "127.0.0.1"),
                autoStart: cfg.get("copilotLmApi.autoStart", true),
                selectedModel: cfg.get("prMonitor.selectedModel", ""),
            };
        },
        async saveSettings(patch) {
            const cfg = vscode.workspace.getConfiguration();
            const target = vscode.ConfigurationTarget.Global;
            if (patch.port !== undefined) {
                await cfg.update("copilotLmApi.port", patch.port, target);
            }
            if (patch.host !== undefined) {
                await cfg.update("copilotLmApi.host", patch.host, target);
            }
            if (patch.autoStart !== undefined) {
                await cfg.update("copilotLmApi.autoStart", patch.autoStart, target);
            }
            if (patch.selectedModel !== undefined) {
                await cfg.update("prMonitor.selectedModel", patch.selectedModel, target);
            }
        },
        stopServer() {
            stopServer();
        },
        async restartServer(port, host) {
            stopServer();
            apiServer = new server_1.ApiServer();
            apiServer.setCallbacks(makeCallbacks(context));
            try {
                await apiServer.start(host, port);
                const url = `http://${host === "0.0.0.0" ? "localhost" : host}:${port}`;
                updateStatusBar(true, url);
            }
            catch (err) {
                apiServer = null;
                updateStatusBar(false);
                vscode.window.showErrorMessage(`Copilot LM API failed to restart: ${err.message}`);
            }
        },
    };
}
async function startServer(context) {
    if (apiServer?.isRunning())
        return;
    const { host, port } = getServerConfig();
    apiServer = new server_1.ApiServer();
    apiServer.setCallbacks(makeCallbacks(context));
    try {
        await apiServer.start(host, port);
        const url = `http://${host === "0.0.0.0" ? "localhost" : host}:${port}`;
        updateStatusBar(true, url);
    }
    catch (err) {
        apiServer = null;
        updateStatusBar(false);
        vscode.window.showErrorMessage(`Copilot LM API failed to start: ${err.message}`);
    }
}
function stopServer() {
    apiServer?.stop();
    apiServer = null;
    updateStatusBar(false);
}
function updateStatusBar(running, url) {
    if (running && url) {
        statusBarItem.text = `$(broadcast) Copilot API: ${url}`;
        statusBarItem.tooltip = "Copilot LM API running. Click to stop.";
        statusBarItem.command = "copilot-lm-api.stopServer";
    }
    else {
        statusBarItem.text = `$(circle-slash) Copilot API: stopped`;
        statusBarItem.tooltip = "Click to start Copilot LM API server";
        statusBarItem.command = "copilot-lm-api.startServer";
        statusBarItem.color = undefined;
    }
    statusBarItem.show();
}
async function activate(context) {
    console.log("[PR Monitor] Activating...");
    // ── LM API server (existing) ──────────────────────────────────────────
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    context.subscriptions.push(statusBarItem);
    updateStatusBar(false);
    context.subscriptions.push(vscode.commands.registerCommand("copilot-lm-api.startServer", () => startServer(context)), vscode.commands.registerCommand("copilot-lm-api.stopServer", () => stopServer()), vscode.commands.registerCommand("copilot-lm-api.showStatus", async () => {
        const { host, port } = getServerConfig();
        const url = `http://${host === "0.0.0.0" ? "localhost" : host}:${port}`;
        const running = apiServer?.isRunning() ?? false;
        const choice = await vscode.window.showInformationMessage(running ? `Server RUNNING at ${url}` : "Server STOPPED", running ? "Stop" : "Start");
        if (choice === "Start")
            await startServer(context);
        else if (choice === "Stop")
            stopServer();
    }));
    if (getServerConfig().autoStart) {
        setTimeout(() => void startServer(context), 2000);
    }
    // ── PR Monitor ───────────────────────────────────────────────────────
    const storage = new storageManager_1.StorageManager(context);
    const configManager = new configManager_1.ConfigManager(context);
    const settings = storage.get().settings;
    const analyzer = new lmAnalyzer_1.LmAnalyzer(settings.selectedModel);
    pollManager = new pollManager_1.PollManager(storage, configManager, analyzer);
    context.subscriptions.push(vscode.commands.registerCommand("pr-monitor.openDashboard", () => {
        dashboardPanel_1.DashboardPanel.createOrShow(context, storage, pollManager, configManager);
    }), vscode.commands.registerCommand("pr-monitor.pollNow", () => {
        void pollManager.pollNow();
    }));
    // Open dashboard on startup if repos are configured
    const { repos } = storage.get();
    if (repos.length > 0) {
        dashboardPanel_1.DashboardPanel.createOrShow(context, storage, pollManager, configManager);
    }
    // Start polling (with a small delay to let Copilot initialize)
    setTimeout(() => pollManager.start(), 3000);
    console.log("[PR Monitor] Activated.");
}
function deactivate() {
    stopServer();
    pollManager?.dispose();
}
