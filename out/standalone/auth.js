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
exports.AuthManager = void 0;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
const httpClient_1 = require("../api/httpClient");
const CONFIG_DIR = path.join(os.homedir(), ".copilot-lm-api");
const AUTH_FILE = path.join(CONFIG_DIR, "auth.json");
// GitHub Copilot OAuth app client ID (used by copilot.vim and other community tools)
const CLIENT_ID = "Iv1.b507a08c87ecfe98";
class AuthManager {
    auth = null;
    load() {
        try {
            this.auth = JSON.parse(fs.readFileSync(AUTH_FILE, "utf-8"));
            return true;
        }
        catch {
            return false;
        }
    }
    save() {
        if (!this.auth)
            return;
        fs.mkdirSync(CONFIG_DIR, { recursive: true });
        fs.writeFileSync(AUTH_FILE, JSON.stringify(this.auth, null, 2), "utf-8");
    }
    isAuthenticated() {
        return !!this.auth?.githubToken;
    }
    /** Run GitHub device OAuth flow. Prints instructions to stdout and waits. */
    async runDeviceFlow() {
        // Step 1 — request device code
        const devRes = await (0, httpClient_1.httpsRequest)({
            hostname: "github.com",
            path: "/login/device/code",
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                Accept: "application/json",
                "User-Agent": "copilot-lm-api/1.0",
            },
        }, `client_id=${CLIENT_ID}&scope=read:user`);
        if (devRes.status !== 200) {
            throw new Error(`Device flow error ${devRes.status}: ${devRes.data}`);
        }
        const dev = JSON.parse(devRes.data);
        console.log("\n\x1b[36m🔑 GitHub Authentication Required\x1b[0m");
        console.log("─".repeat(52));
        console.log(`  1. Open:  \x1b[1m${dev.verification_uri}\x1b[0m`);
        console.log(`  2. Enter: \x1b[1m\x1b[33m${dev.user_code}\x1b[0m`);
        console.log("─".repeat(52));
        console.log("  Waiting for you to authorize in the browser...\n");
        // Open browser automatically
        try {
            const { exec } = await import("child_process");
            const cmd = process.platform === "darwin"
                ? "open"
                : process.platform === "win32"
                    ? "start"
                    : "xdg-open";
            exec(`${cmd} "${dev.verification_uri}"`);
        }
        catch {
            // ignore — user can open manually
        }
        const githubToken = await this.pollForToken(dev.device_code, dev.interval);
        this.auth = { githubToken, copilotToken: "", copilotTokenExpiry: 0 };
        await this.refreshCopilotToken();
        this.save();
        console.log("\x1b[32m✓ Authenticated successfully!\x1b[0m\n");
    }
    async pollForToken(deviceCode, interval) {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        let waited = 0;
        const timeout = 300_000; // 5 min
        while (waited < timeout) {
            await sleep(interval * 1000);
            waited += interval * 1000;
            const res = await (0, httpClient_1.httpsRequest)({
                hostname: "github.com",
                path: "/login/oauth/access_token",
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                    Accept: "application/json",
                    "User-Agent": "copilot-lm-api/1.0",
                },
            }, `client_id=${CLIENT_ID}&device_code=${deviceCode}&grant_type=urn:ietf:params:oauth:grant-type:device_code`);
            const data = JSON.parse(res.data);
            if (data.access_token)
                return data.access_token;
            if (data.error === "access_denied")
                throw new Error("Authorization denied by user.");
            if (data.error === "slow_down")
                interval = (data.interval ?? interval) + 5;
            if (data.error && data.error !== "authorization_pending" && data.error !== "slow_down") {
                throw new Error(`Auth error: ${data.error}`);
            }
        }
        throw new Error("Authentication timed out. Run again to retry.");
    }
    /** Returns a valid Copilot API token, refreshing if needed (tokens expire ~30 min). */
    async getCopilotToken() {
        if (!this.auth?.githubToken)
            throw new Error("Not authenticated. Run: copilot-lm-api --auth");
        // Refresh if expired or expiring within 60 seconds
        if (Date.now() >= this.auth.copilotTokenExpiry - 60_000) {
            await this.refreshCopilotToken();
            this.save();
        }
        return this.auth.copilotToken;
    }
    async refreshCopilotToken() {
        const res = await (0, httpClient_1.httpsRequest)({
            hostname: "api.github.com",
            path: "/copilot_internal/v2/token",
            method: "GET",
            headers: {
                Authorization: `token ${this.auth.githubToken}`,
                Accept: "application/json",
                "User-Agent": "copilot-lm-api/1.0",
                "Editor-Version": "vscode/1.90.0",
                "Editor-Plugin-Version": "copilot-chat/0.20.0",
            },
        });
        if (res.status === 401) {
            // GitHub token revoked — need to re-auth
            this.auth = null;
            this.save();
            throw new Error("GitHub token expired. Run: copilot-lm-api --auth");
        }
        if (res.status !== 200) {
            throw new Error(`Failed to get Copilot token (${res.status}). Do you have an active Copilot subscription?`);
        }
        const data = JSON.parse(res.data);
        this.auth.copilotToken = data.token;
        this.auth.copilotTokenExpiry = new Date(data.expires_at).getTime();
    }
    logout() {
        this.auth = null;
        try {
            fs.unlinkSync(AUTH_FILE);
        }
        catch { /* ignore */ }
        console.log("Logged out. Auth data removed.");
    }
}
exports.AuthManager = AuthManager;
