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
exports.ApiServer = void 0;
const http = __importStar(require("http"));
const vscode = __importStar(require("vscode"));
const webui_1 = require("./webui");
function corsHeaders() {
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
    };
}
function sendJson(res, status, body) {
    const json = JSON.stringify(body, null, 2);
    res.writeHead(status, {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(json),
        ...corsHeaders(),
    });
    res.end(json);
}
function sendError(res, status, message) {
    sendJson(res, status, { error: { message, code: status } });
}
async function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
        req.on("error", reject);
    });
}
async function getModels() {
    const models = await vscode.lm.selectChatModels();
    return models.map((m) => ({
        id: `${m.vendor}/${m.family}`,
        vendor: m.vendor,
        family: m.family,
        version: m.version,
        maxInputTokens: m.maxInputTokens,
    }));
}
async function selectModel(modelId) {
    let selector = {};
    if (modelId) {
        // Support "vendor/family" format or just family name
        if (modelId.includes("/")) {
            const [vendor, family] = modelId.split("/", 2);
            selector = { vendor, family };
        }
        else {
            selector = { family: modelId };
        }
    }
    const models = await vscode.lm.selectChatModels(selector);
    if (models.length === 0) {
        throw new Error(modelId
            ? `Model "${modelId}" not found. Make sure GitHub Copilot is installed and signed in.`
            : "No language models available. Make sure GitHub Copilot is installed and signed in.");
    }
    return models[0];
}
function buildLmMessages(messages) {
    return messages.map((msg) => {
        if (msg.role === "user") {
            return vscode.LanguageModelChatMessage.User(msg.content);
        }
        else if (msg.role === "assistant") {
            return vscode.LanguageModelChatMessage.Assistant(msg.content);
        }
        else {
            // system messages are sent as user messages with a note
            return vscode.LanguageModelChatMessage.User(`[System]: ${msg.content}`);
        }
    });
}
async function handleChat(req, res, token) {
    let body;
    try {
        const raw = await readBody(req);
        body = JSON.parse(raw);
    }
    catch {
        return sendError(res, 400, "Invalid JSON body");
    }
    if (!body.messages || !Array.isArray(body.messages)) {
        return sendError(res, 400, "messages array is required");
    }
    let model;
    try {
        model = await selectModel(body.model);
    }
    catch (err) {
        return sendError(res, 404, err.message);
    }
    const lmMessages = buildLmMessages(body.messages);
    const isStream = body.stream === true;
    const completionId = `chatcmpl-${Date.now()}`;
    const created = Math.floor(Date.now() / 1000);
    const modelId = `${model.vendor}/${model.family}`;
    if (isStream) {
        // Server-Sent Events streaming — fully OpenAI-compatible chunks
        res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
            ...corsHeaders(),
        });
        // Opening chunk: role delta
        res.write(`data: ${JSON.stringify({
            id: completionId,
            object: "chat.completion.chunk",
            created,
            model: modelId,
            choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
        })}\n\n`);
        try {
            const response = await model.sendRequest(lmMessages, {}, token);
            for await (const chunk of response.text) {
                res.write(`data: ${JSON.stringify({
                    id: completionId,
                    object: "chat.completion.chunk",
                    created,
                    model: modelId,
                    choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }],
                })}\n\n`);
            }
            // Final chunk: finish_reason
            res.write(`data: ${JSON.stringify({
                id: completionId,
                object: "chat.completion.chunk",
                created,
                model: modelId,
                choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            })}\n\n`);
            res.write("data: [DONE]\n\n");
        }
        catch (err) {
            res.write(`data: ${JSON.stringify({
                error: { message: err.message, type: "server_error" },
            })}\n\n`);
        }
        res.end();
    }
    else {
        // Non-streaming response
        try {
            const response = await model.sendRequest(lmMessages, {}, token);
            let fullText = "";
            for await (const chunk of response.text) {
                fullText += chunk;
            }
            // Rough token estimate (4 chars ≈ 1 token)
            const promptChars = body.messages.reduce((n, m) => n + m.content.length, 0);
            const promptTokens = Math.ceil(promptChars / 4);
            const completionTokens = Math.ceil(fullText.length / 4);
            sendJson(res, 200, {
                id: completionId,
                object: "chat.completion",
                created,
                model: modelId,
                choices: [
                    {
                        index: 0,
                        message: { role: "assistant", content: fullText },
                        finish_reason: "stop",
                    },
                ],
                usage: {
                    prompt_tokens: promptTokens,
                    completion_tokens: completionTokens,
                    total_tokens: promptTokens + completionTokens,
                },
            });
        }
        catch (err) {
            sendError(res, 500, err.message);
        }
    }
}
async function handleSimpleChat(req, res, token) {
    let body;
    try {
        const raw = await readBody(req);
        body = JSON.parse(raw);
    }
    catch {
        return sendError(res, 400, "Invalid JSON body");
    }
    if (!body.messages || !Array.isArray(body.messages)) {
        return sendError(res, 400, "messages array is required");
    }
    let model;
    try {
        model = await selectModel(body.model);
    }
    catch (err) {
        return sendError(res, 404, err.message);
    }
    const lmMessages = buildLmMessages(body.messages);
    try {
        const response = await model.sendRequest(lmMessages, {}, token);
        let reply = "";
        for await (const chunk of response.text) {
            reply += chunk;
        }
        // Return clean simple response — just the assistant reply
        sendJson(res, 200, {
            model: `${model.vendor}/${model.family}`,
            message: {
                role: "assistant",
                content: reply,
            },
        });
    }
    catch (err) {
        sendError(res, 500, err.message);
    }
}
async function handleRequest(req, res, token, callbacks) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method?.toUpperCase() ?? "GET";
    // Handle CORS preflight
    if (method === "OPTIONS") {
        res.writeHead(204, corsHeaders());
        res.end();
        return;
    }
    // GET /models — list available models
    if (method === "GET" && url.pathname === "/models") {
        try {
            const models = await getModels();
            sendJson(res, 200, { models });
        }
        catch (err) {
            sendError(res, 500, err.message);
        }
        return;
    }
    // OpenAI-compatible: GET /v1/models
    if (method === "GET" && url.pathname === "/v1/models") {
        try {
            const models = await getModels();
            sendJson(res, 200, {
                object: "list",
                data: models.map((m) => ({
                    id: m.id,
                    object: "model",
                    created: Math.floor(Date.now() / 1000),
                    owned_by: m.vendor,
                })),
            });
        }
        catch (err) {
            sendError(res, 500, err.message);
        }
        return;
    }
    // POST /chat — simple chat, always returns complete assembled text
    if (method === "POST" && url.pathname === "/chat") {
        await handleSimpleChat(req, res, token);
        return;
    }
    // OpenAI-compatible: POST /v1/chat/completions
    if (method === "POST" && url.pathname === "/v1/chat/completions") {
        await handleChat(req, res, token);
        return;
    }
    // GET / — web UI dashboard
    if (method === "GET" && url.pathname === "/") {
        const serverPort = req.socket.localPort ?? 3100;
        const html = (0, webui_1.getWebUI)(serverPort);
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": Buffer.byteLength(html) });
        res.end(html);
        return;
    }
    // GET /ui.js — web UI script (served separately to avoid inline-script CSP blocks)
    if (method === "GET" && url.pathname === "/ui.js") {
        const js = (0, webui_1.getWebUIScript)();
        res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Content-Length": Buffer.byteLength(js), ...corsHeaders() });
        res.end(js);
        return;
    }
    // GET /api/settings — return current extension settings
    if (method === "GET" && url.pathname === "/api/settings") {
        if (!callbacks) {
            return sendError(res, 503, "Settings not available");
        }
        sendJson(res, 200, callbacks.getSettings());
        return;
    }
    // POST /api/settings — save settings to VSCode config
    if (method === "POST" && url.pathname === "/api/settings") {
        if (!callbacks) {
            return sendError(res, 503, "Settings not available");
        }
        try {
            const raw = await readBody(req);
            const patch = JSON.parse(raw);
            await callbacks.saveSettings(patch);
            sendJson(res, 200, { ok: true, settings: callbacks.getSettings() });
        }
        catch (err) {
            sendError(res, 400, err.message);
        }
        return;
    }
    // POST /api/server/stop — stop the API server
    if (method === "POST" && url.pathname === "/api/server/stop") {
        if (!callbacks) {
            return sendError(res, 503, "Not available");
        }
        sendJson(res, 200, { ok: true });
        setImmediate(() => callbacks.stopServer());
        return;
    }
    // POST /api/server/restart — restart with (optionally new) port/host
    if (method === "POST" && url.pathname === "/api/server/restart") {
        if (!callbacks) {
            return sendError(res, 503, "Not available");
        }
        try {
            const raw = await readBody(req);
            const body = raw ? JSON.parse(raw) : {};
            const current = callbacks.getSettings();
            const port = typeof body.port === "number" ? body.port : current.port;
            const host = typeof body.host === "string" ? body.host : current.host;
            sendJson(res, 200, { ok: true, port, host });
            setImmediate(() => callbacks.restartServer(port, host));
        }
        catch (err) {
            sendError(res, 400, err.message);
        }
        return;
    }
    sendError(res, 404, `Route not found: ${method} ${url.pathname}`);
}
class ApiServer {
    server = null;
    tokenSource = new vscode.CancellationTokenSource();
    callbacks = null;
    setCallbacks(cb) {
        this.callbacks = cb;
    }
    async start(host, port) {
        if (this.server) {
            throw new Error("Server is already running");
        }
        this.tokenSource = new vscode.CancellationTokenSource();
        const token = this.tokenSource.token;
        this.server = http.createServer((req, res) => {
            handleRequest(req, res, token, this.callbacks).catch((err) => {
                console.error("[copilot-lm-api] Unhandled error:", err);
                if (!res.headersSent) {
                    sendError(res, 500, "Internal server error");
                }
            });
        });
        await new Promise((resolve, reject) => {
            this.server.listen(port, host, () => resolve());
            this.server.once("error", reject);
        });
    }
    stop() {
        this.tokenSource.cancel();
        if (this.server) {
            this.server.close();
            this.server = null;
        }
    }
    isRunning() {
        return this.server !== null && this.server.listening;
    }
}
exports.ApiServer = ApiServer;
