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
exports.CopilotClient = void 0;
const https = __importStar(require("https"));
class CopilotClient {
    auth;
    constructor(auth) {
        this.auth = auth;
    }
    async listModels() {
        const token = await this.auth.getCopilotToken();
        const res = await this.get("/models", token);
        const data = JSON.parse(res);
        return (data.data ?? []).map((m) => {
            const parts = m.id.split("/");
            const family = parts.length > 1 ? parts.slice(1).join("/") : m.id;
            return {
                id: m.id,
                vendor: parts[0] ?? "copilot",
                family,
                version: "latest",
                maxInputTokens: m.capabilities?.limits?.max_prompt_tokens ?? 8192,
            };
        });
    }
    /** Stream chat chunks as an async generator. Always streams from Copilot for efficiency. */
    async *chat(body, signal) {
        const token = await this.auth.getCopilotToken();
        const payload = JSON.stringify({
            model: body.model ?? "gpt-4o",
            messages: body.messages,
            stream: true,
            temperature: body.temperature ?? 0.1,
            max_tokens: body.max_tokens ?? 8192,
            n: 1,
        });
        const chunks = this.streamRequest("/chat/completions", token, payload, signal);
        yield* chunks;
    }
    async *streamRequest(path, token, payload, signal) {
        const response = await new Promise((resolve, reject) => {
            const req = https.request({
                hostname: "api.githubcopilot.com",
                path,
                method: "POST",
                headers: {
                    ...this.headers(token),
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                },
            }, resolve);
            req.on("error", reject);
            signal.addEventListener("abort", () => req.destroy());
            req.write(payload);
            req.end();
        });
        if (response.statusCode !== 200) {
            const body = await readFull(response);
            throw new Error(`Copilot API error ${response.statusCode}: ${body}`);
        }
        let buf = "";
        for await (const chunk of response) {
            if (signal.aborted)
                return;
            buf += chunk.toString("utf-8");
            const lines = buf.split("\n");
            buf = lines.pop() ?? "";
            for (const line of lines) {
                if (!line.startsWith("data: "))
                    continue;
                const raw = line.slice(6).trim();
                if (raw === "[DONE]")
                    return;
                try {
                    const evt = JSON.parse(raw);
                    const content = evt.choices?.[0]?.delta?.content;
                    if (typeof content === "string" && content)
                        yield content;
                }
                catch {
                    // skip malformed SSE line
                }
            }
        }
    }
    async get(path, token) {
        return new Promise((resolve, reject) => {
            const req = https.request({
                hostname: "api.githubcopilot.com",
                path,
                method: "GET",
                headers: this.headers(token),
            }, (res) => {
                const chunks = [];
                res.on("data", (c) => chunks.push(c));
                res.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
                res.on("error", reject);
            });
            req.on("error", reject);
            req.end();
        });
    }
    headers(token) {
        return {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            "User-Agent": "copilot-lm-api/1.0",
            "Editor-Version": "vscode/1.90.0",
            "Editor-Plugin-Version": "copilot-chat/0.20.0",
            "Copilot-Integration-Id": "vscode-chat",
            "OpenAI-Intent": "conversation-panel",
        };
    }
}
exports.CopilotClient = CopilotClient;
function readFull(res) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
        res.on("error", reject);
    });
}
