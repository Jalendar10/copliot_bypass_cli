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
exports.StandaloneServer = void 0;
const http = __importStar(require("http"));
const webui_1 = require("../webui");
function corsHeaders() {
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };
}
function sendJson(res, status, body) {
    const json = JSON.stringify(body, null, 2);
    res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(json), ...corsHeaders() });
    res.end(json);
}
function sendError(res, status, message) {
    sendJson(res, status, { error: { message, code: status } });
}
async function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
        req.on("error", reject);
    });
}
async function handleRequest(req, res, client, settings, onStop, onRestart) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method?.toUpperCase() ?? "GET";
    // Per-request cancellation: abort upstream Copilot call when client disconnects
    const ac = new AbortController();
    req.on("close", () => { if (!res.writableEnded)
        ac.abort(); });
    if (method === "OPTIONS") {
        res.writeHead(204, corsHeaders());
        res.end();
        return;
    }
    // ── GET /  ────────────────────────────────────────────────
    if (method === "GET" && url.pathname === "/") {
        const port = req.socket.localPort ?? 3100;
        const html = (0, webui_1.getWebUI)(port);
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": Buffer.byteLength(html) });
        res.end(html);
        return;
    }
    // ── GET /ui.js ────────────────────────────────────────────
    if (method === "GET" && url.pathname === "/ui.js") {
        const js = (0, webui_1.getWebUIScript)();
        res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Content-Length": Buffer.byteLength(js), ...corsHeaders() });
        res.end(js);
        return;
    }
    // ── GET /models ───────────────────────────────────────────
    if (method === "GET" && url.pathname === "/models") {
        try {
            const models = await client.listModels();
            sendJson(res, 200, { models });
        }
        catch (err) {
            sendError(res, 500, err.message);
        }
        return;
    }
    // ── GET /v1/models ────────────────────────────────────────
    if (method === "GET" && url.pathname === "/v1/models") {
        try {
            const models = await client.listModels();
            sendJson(res, 200, {
                object: "list",
                data: models.map((m) => ({ id: m.id, object: "model", created: Math.floor(Date.now() / 1000), owned_by: m.vendor })),
            });
        }
        catch (err) {
            sendError(res, 500, err.message);
        }
        return;
    }
    // ── POST /chat — simple, non-streaming ───────────────────
    if (method === "POST" && url.pathname === "/chat") {
        let body;
        try {
            body = JSON.parse(await readBody(req));
        }
        catch {
            return sendError(res, 400, "Invalid JSON body");
        }
        if (!body.messages?.length)
            return sendError(res, 400, "messages array is required");
        const req2 = buildCopilotRequest(body, settings);
        try {
            let reply = "";
            for await (const chunk of client.chat(req2, ac.signal))
                reply += chunk;
            sendJson(res, 200, { model: req2.model, message: { role: "assistant", content: reply } });
        }
        catch (err) {
            sendError(res, 500, err.message);
        }
        return;
    }
    // ── POST /v1/chat/completions — OpenAI-compatible ─────────
    if (method === "POST" && url.pathname === "/v1/chat/completions") {
        let body;
        try {
            body = JSON.parse(await readBody(req));
        }
        catch {
            return sendError(res, 400, "Invalid JSON body");
        }
        if (!body.messages?.length)
            return sendError(res, 400, "messages array is required");
        const req2 = buildCopilotRequest(body, settings);
        const completionId = `chatcmpl-${Date.now()}`;
        const created = Math.floor(Date.now() / 1000);
        if (body.stream) {
            res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", ...corsHeaders() });
            // Opening role chunk
            res.write(`data: ${JSON.stringify({ id: completionId, object: "chat.completion.chunk", created, model: req2.model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] })}\n\n`);
            try {
                for await (const chunk of client.chat(req2, ac.signal)) {
                    res.write(`data: ${JSON.stringify({ id: completionId, object: "chat.completion.chunk", created, model: req2.model, choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }] })}\n\n`);
                }
                res.write(`data: ${JSON.stringify({ id: completionId, object: "chat.completion.chunk", created, model: req2.model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
                res.write("data: [DONE]\n\n");
            }
            catch (err) {
                res.write(`data: ${JSON.stringify({ error: { message: err.message, type: "server_error" } })}\n\n`);
            }
            res.end();
        }
        else {
            try {
                let fullText = "";
                for await (const chunk of client.chat(req2, ac.signal))
                    fullText += chunk;
                const promptTokens = Math.ceil(body.messages.reduce((n, m) => n + m.content.length, 0) / 4);
                const completionTokens = Math.ceil(fullText.length / 4);
                sendJson(res, 200, {
                    id: completionId, object: "chat.completion", created, model: req2.model,
                    choices: [{ index: 0, message: { role: "assistant", content: fullText }, finish_reason: "stop" }],
                    usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens },
                });
            }
            catch (err) {
                sendError(res, 500, err.message);
            }
        }
        return;
    }
    // ── GET /api/settings ─────────────────────────────────────
    if (method === "GET" && url.pathname === "/api/settings") {
        sendJson(res, 200, settings.getSettings());
        return;
    }
    // ── POST /api/settings ────────────────────────────────────
    if (method === "POST" && url.pathname === "/api/settings") {
        try {
            const patch = JSON.parse(await readBody(req));
            settings.saveSettings(patch);
            sendJson(res, 200, { ok: true, settings: settings.getSettings() });
        }
        catch (err) {
            sendError(res, 400, err.message);
        }
        return;
    }
    // ── POST /api/server/stop ─────────────────────────────────
    if (method === "POST" && url.pathname === "/api/server/stop") {
        sendJson(res, 200, { ok: true });
        setImmediate(onStop);
        return;
    }
    // ── POST /api/server/restart ──────────────────────────────
    if (method === "POST" && url.pathname === "/api/server/restart") {
        try {
            const raw = await readBody(req);
            const body = raw ? JSON.parse(raw) : {};
            const cur = settings.getSettings();
            const port = typeof body.port === "number" ? body.port : cur.port;
            const host = typeof body.host === "string" ? body.host : cur.host;
            sendJson(res, 200, { ok: true, port, host });
            setImmediate(() => void onRestart(port, host));
        }
        catch (err) {
            sendError(res, 400, err.message);
        }
        return;
    }
    sendError(res, 404, `Route not found: ${method} ${url.pathname}`);
}
function buildCopilotRequest(body, settings) {
    const defaultModel = settings.getSettings().selectedModel;
    return {
        model: body.model || defaultModel || "gpt-4o",
        messages: body.messages,
        temperature: body.temperature,
        max_tokens: body.max_tokens,
    };
}
class StandaloneServer {
    client;
    settings;
    server = null;
    constructor(client, settings) {
        this.client = client;
        this.settings = settings;
    }
    async start(host, port) {
        if (this.server)
            throw new Error("Server already running");
        this.server = http.createServer((req, res) => {
            handleRequest(req, res, this.client, this.settings, () => { this.stop(); process.exit(0); }, async (p, h) => { this.stop(); await this.start(h, p); }).catch((err) => {
                console.error("[copilot-lm-api]", err);
                if (!res.headersSent)
                    sendError(res, 500, "Internal server error");
            });
        });
        await new Promise((resolve, reject) => {
            this.server.listen(port, host, resolve);
            this.server.once("error", reject);
        });
    }
    stop() {
        this.server?.close();
        this.server = null;
    }
    isRunning() {
        return this.server?.listening ?? false;
    }
}
exports.StandaloneServer = StandaloneServer;
