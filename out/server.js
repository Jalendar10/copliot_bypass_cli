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
        const html = getWebUI(serverPort);
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": Buffer.byteLength(html) });
        res.end(html);
        return;
    }
    // GET /ui.js — web UI script (served separately to avoid inline-script CSP blocks)
    if (method === "GET" && url.pathname === "/ui.js") {
        const js = getWebUIScript();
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
function getWebUI(port) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Copilot LM API</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{
  --bg:#1e1e1e;--bg2:#252526;--bg3:#2d2d30;--bg4:#3c3c3c;
  --fg:#cccccc;--fg2:#9d9d9d;--accent:#0e9bff;--accent2:#1a8fff;
  --green:#4ec9b0;--yellow:#dcdcaa;--red:#f44747;--purple:#c586c0;
  --border:#3e3e42;--font:'Segoe UI',system-ui,sans-serif;
}
body{font-family:var(--font);background:var(--bg);color:var(--fg);min-height:100vh;display:flex;flex-direction:column}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
code{background:var(--bg3);padding:2px 6px;border-radius:3px;font-family:'Cascadia Code','Fira Code',monospace;font-size:12px;color:var(--green)}
pre{background:var(--bg3);border:1px solid var(--border);border-radius:6px;padding:14px 16px;overflow-x:auto;font-family:'Cascadia Code','Fira Code',monospace;font-size:12px;line-height:1.6;position:relative}
pre .copy-btn{position:absolute;top:8px;right:8px;background:var(--bg4);color:var(--fg2);border:none;padding:3px 8px;border-radius:3px;cursor:pointer;font-size:10px;font-family:var(--font)}
pre .copy-btn:hover{background:var(--accent);color:#fff}
button{background:var(--accent);color:#fff;border:none;padding:8px 18px;border-radius:5px;cursor:pointer;font-size:13px;font-family:var(--font);transition:background .15s}
button:hover{background:var(--accent2)}
button.sec{background:var(--bg3);color:var(--fg);border:1px solid var(--border)}
button.sec:hover{background:var(--bg4)}
button.danger{background:#c0392b}
button.danger:hover{background:#e74c3c}
input,select,textarea{background:var(--bg3);color:var(--fg);border:1px solid var(--border);padding:8px 12px;border-radius:5px;font-size:13px;font-family:var(--font);outline:none;width:100%}
input:focus,select:focus,textarea:focus{border-color:var(--accent)}
select option{background:var(--bg2)}
label{font-size:12px;color:var(--fg2);display:block;margin-bottom:5px}

/* Header */
header{background:var(--bg2);border-bottom:1px solid var(--border);padding:0 32px;display:flex;align-items:center;justify-content:space-between;height:56px;flex-shrink:0}
.logo{display:flex;align-items:center;gap:10px;font-size:16px;font-weight:600}
.logo-icon{width:32px;height:32px;background:linear-gradient(135deg,#0e9bff,#7c3aed);border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:16px}
.status-dot{width:8px;height:8px;border-radius:50%;background:#4ec9b0;animation:pulse 2s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.5}}
.status-pill{display:flex;align-items:center;gap:6px;background:var(--bg3);border:1px solid var(--border);padding:4px 12px;border-radius:20px;font-size:12px}

/* Nav tabs */
nav{background:var(--bg2);border-bottom:1px solid var(--border);display:flex;padding:0 32px;gap:4px}
.nav-btn{background:transparent;color:var(--fg2);border:none;border-bottom:2px solid transparent;padding:12px 16px;cursor:pointer;font-size:13px;font-family:var(--font);border-radius:0;transition:color .15s}
.nav-btn:hover{color:var(--fg);background:var(--bg3)}
.nav-btn.active{color:var(--accent);border-bottom-color:var(--accent)}

/* Layout */
.content{flex:1;padding:32px;max-width:1100px;width:100%;margin:0 auto}
.tab-panel{display:none}
.tab-panel.active{display:block}
.page-title{font-size:20px;font-weight:600;margin-bottom:6px}
.page-sub{font-size:13px;color:var(--fg2);margin-bottom:28px}

/* Cards */
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:28px}
.card{background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:20px}
.card-label{font-size:11px;text-transform:uppercase;letter-spacing:.6px;color:var(--fg2);margin-bottom:6px}
.card-value{font-size:26px;font-weight:700;color:var(--accent)}
.card-sub{font-size:11px;color:var(--fg2);margin-top:3px}

/* Chat */
.chat-wrap{display:flex;gap:20px;align-items:flex-start}
.chat-sidebar{width:220px;flex-shrink:0}
.chat-main{flex:1;min-width:0}
.chat-box{background:var(--bg2);border:1px solid var(--border);border-radius:8px;height:420px;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:12px;margin-bottom:12px}
.msg{max-width:85%;padding:10px 14px;border-radius:8px;font-size:13px;line-height:1.6;word-break:break-word;white-space:pre-wrap}
.msg.user{background:var(--accent);color:#fff;align-self:flex-end;border-bottom-right-radius:2px}
.msg.assistant{background:var(--bg3);align-self:flex-start;border-bottom-left-radius:2px}
.msg.assistant code{background:var(--bg4)}
.msg.system{background:transparent;color:var(--fg2);font-size:11px;align-self:center;font-style:italic}
.chat-input-row{display:flex;gap:8px;align-items:flex-end}
.chat-input-row textarea{resize:none;height:44px;line-height:1.5;padding-top:11px}
.chat-input-row button{flex-shrink:0;height:44px;padding:0 18px}
.thinking{color:var(--fg2);font-style:italic;font-size:12px}

/* Endpoint table */
.ep-table{width:100%;border-collapse:collapse;margin-bottom:24px}
.ep-table th{text-align:left;padding:10px 14px;border-bottom:2px solid var(--border);font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--fg2)}
.ep-table td{padding:10px 14px;border-bottom:1px solid var(--border);font-size:13px;vertical-align:top}
.ep-table tr:hover td{background:var(--bg3)}
.method{display:inline-block;padding:2px 8px;border-radius:3px;font-size:11px;font-weight:700;font-family:monospace}
.GET{background:#1a5c2e;color:#4ec9b0}.POST{background:#1a3f6f;color:#6bb5ff}.PATCH{background:#4a3820;color:#dcdcaa}
.section-hd{font-size:15px;font-weight:600;margin:24px 0 14px;padding-bottom:8px;border-bottom:1px solid var(--border)}

/* Model cards */
.model-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}
.model-card{background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:18px;cursor:pointer;transition:border-color .15s}
.model-card:hover,.model-card.sel{border-color:var(--accent)}
.model-name{font-size:14px;font-weight:600;margin-bottom:4px}
.model-meta{font-size:11px;color:var(--fg2);line-height:1.7}
.model-badge{display:inline-block;background:var(--bg3);border:1px solid var(--border);padding:2px 8px;border-radius:3px;font-size:10px;margin-top:6px}
.loading{color:var(--fg2);font-size:13px;font-style:italic}

/* Settings */
.settings-grid{display:grid;grid-template-columns:1fr 1fr;gap:28px;max-width:860px}
.settings-group{background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:20px}
.settings-group h3{font-size:13px;font-weight:600;margin-bottom:16px;padding-bottom:10px;border-bottom:1px solid var(--border)}
.field{margin-bottom:14px}
.range-row{display:flex;gap:8px;align-items:center}
.range-row input{flex:1}
.range-row span{min-width:36px;text-align:right;font-size:12px}
.copy-ok{color:#4ec9b0;font-size:11px;margin-left:8px;display:none}
.toggle-row{display:flex;align-items:center;gap:10px;margin-bottom:14px}
.toggle-row input[type=checkbox]{width:auto;flex-shrink:0}
.toggle-row label{margin:0;font-size:13px;color:var(--fg)}
.settings-msg{font-size:12px;padding:8px 12px;border-radius:4px;margin-top:12px}
.settings-msg.ok{background:#1a3d2e;color:#4ec9b0;border:1px solid #2a5a3e}
.settings-msg.err{background:#3d1a1a;color:#f44747;border:1px solid #5a2a2a}
.ctrl-row{display:flex;gap:10px;flex-wrap:wrap;margin-top:6px}
.url-row{display:flex;gap:8px}
.url-row input{flex:1}
.url-row button{flex-shrink:0}

/* Onboarding */
.ob-steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;margin-top:4px}
.ob-step{background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:20px}
.step-num{width:28px;height:28px;border-radius:50%;background:var(--accent);color:#fff;font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;margin-bottom:12px}
.step-title{font-size:13px;font-weight:600;margin-bottom:6px}
.step-desc{font-size:12px;color:var(--fg2);line-height:1.6}
</style>
</head>
<body data-port="${port}">

<header>
  <div class="logo">
    <div class="logo-icon">&#x1F916;</div>
    <span>Copilot LM API</span>
  </div>
  <div class="status-pill">
    <div class="status-dot"></div>
    <span id="statusText">Running on port <strong id="portNum">—</strong></span>
  </div>
</header>

<nav>
  <button class="nav-btn active" data-tab="home">&#x1F3E0; Home</button>
  <button class="nav-btn" data-tab="chat">&#x1F4AC; Chat</button>
  <button class="nav-btn" data-tab="models">&#x1F9E0; Models</button>
  <button class="nav-btn" data-tab="docs">&#x1F4D6; API Docs</button>
  <button class="nav-btn" data-tab="settings">&#x2699;&#xFE0F; Settings</button>
</nav>

<div class="content">

  <!-- HOME -->
  <div class="tab-panel active" id="tab-home">
    <div class="page-title">Welcome to Copilot LM API</div>
    <div class="page-sub">GitHub Copilot language models exposed as a local REST API &mdash; no CLI, no tokens, works with any Copilot-enabled VSCode.</div>

    <div class="cards">
      <div class="card"><div class="card-label">Status</div><div class="card-value" style="color:#4ec9b0;font-size:18px">&#x25CF; Running</div><div class="card-sub" id="homePort">Loading...</div></div>
      <div class="card"><div class="card-label">Available Models</div><div class="card-value" id="modelCount">—</div><div class="card-sub">via GitHub Copilot</div></div>
      <div class="card"><div class="card-label">API Version</div><div class="card-value" style="font-size:18px">v0.1.0</div><div class="card-sub">OpenAI-compatible</div></div>
      <div class="card"><div class="card-label">Base URL</div><div class="card-value" style="font-size:14px" id="baseUrl">—</div><div class="card-sub">local only by default</div></div>
    </div>

    <div class="section-hd">&#x1F680; Getting Started</div>
    <div class="ob-steps">
      <div class="ob-step"><div class="step-num">1</div><div class="step-title">Install GitHub Copilot</div><div class="step-desc">Make sure the GitHub Copilot extension is installed in VSCode and you are signed in to your GitHub account.</div></div>
      <div class="ob-step"><div class="step-num">2</div><div class="step-title">Extension auto-starts</div><div class="step-desc">This API server starts automatically when VSCode opens. Check the status bar at the bottom-right for the server URL.</div></div>
      <div class="ob-step"><div class="step-num">3</div><div class="step-title">List available models</div><div class="step-desc">Visit <a href="/models" target="_blank">/models</a> or go to the <a href="#" data-goto="models">Models tab</a> to see which Copilot models are available.</div></div>
      <div class="ob-step"><div class="step-num">4</div><div class="step-title">Send your first request</div><div class="step-desc">Use the <a href="#" data-goto="chat">Chat tab</a> to test directly in the browser, or call the API from any app using the <a href="#" data-goto="docs">API Docs</a>.</div></div>
      <div class="ob-step"><div class="step-num">5</div><div class="step-num" style="background:#7c3aed">&#x2605;</div><div class="step-title">OpenAI-compatible</div><div class="step-desc">Use any OpenAI SDK by pointing <code>baseURL</code> to <code id="ob5url">http://127.0.0.1:3100/v1</code> — no API key needed.</div></div>
    </div>

    <div class="section-hd" style="margin-top:32px">&#x26A1; Quick Test</div>
    <pre id="quickCurl"><span style="color:#6bb5ff">curl</span> -s -X POST <span style="color:#ce9178">http://127.0.0.1:3100/chat</span> \\
  -H <span style="color:#ce9178">"Content-Type: application/json"</span> \\
  -d <span style="color:#ce9178">'{"messages":[{"role":"user","content":"Hello!"}]}'</span><button class="copy-btn" data-copy="quickCurl">Copy</button></pre>
  </div>

  <!-- CHAT -->
  <div class="tab-panel" id="tab-chat">
    <div class="page-title">Chat</div>
    <div class="page-sub">Send messages to GitHub Copilot models directly in the browser.</div>
    <div class="chat-wrap">
      <div class="chat-sidebar">
        <div class="field" style="margin-bottom:12px">
          <label>Model</label>
          <select id="chatModel"><option value="">Auto-select</option></select>
        </div>
        <div class="field" style="margin-bottom:12px">
          <label>System prompt</label>
          <textarea id="sysPrompt" rows="4" style="resize:vertical;font-size:12px" placeholder="You are a helpful assistant..."></textarea>
        </div>
        <button class="sec" id="clearBtn" style="width:100%;margin-bottom:8px">Clear Chat</button>
        <div style="font-size:11px;color:var(--fg2);margin-top:8px">History is maintained locally per session.</div>
      </div>
      <div class="chat-main">
        <div class="chat-box" id="chatBox">
          <div class="msg system">Select a model and start chatting &darr;</div>
        </div>
        <div class="chat-input-row">
          <textarea id="chatInput" placeholder="Type a message... (Enter to send, Shift+Enter for newline)"></textarea>
          <button id="sendBtn">Send</button>
        </div>
      </div>
    </div>
  </div>

  <!-- MODELS -->
  <div class="tab-panel" id="tab-models">
    <div class="page-title">Available Models</div>
    <div class="page-sub">Models provided by GitHub Copilot running inside VSCode.</div>
    <div id="modelGrid" class="model-grid"><div class="loading">Loading models...</div></div>
  </div>

  <!-- DOCS -->
  <div class="tab-panel" id="tab-docs">
    <div class="page-title">API Documentation</div>
    <div class="page-sub">OpenAI-compatible REST API. Use with any OpenAI SDK by setting <code>baseURL</code> to <code id="docsBase">http://127.0.0.1:3100/v1</code>.</div>

    <div class="section-hd">Endpoints</div>
    <table class="ep-table">
      <thead><tr><th>Method</th><th>Path</th><th>Description</th></tr></thead>
      <tbody>
        <tr><td><span class="method GET">GET</span></td><td><code>/</code></td><td>This web UI</td></tr>
        <tr><td><span class="method GET">GET</span></td><td><code>/models</code></td><td>List available Copilot models</td></tr>
        <tr><td><span class="method GET">GET</span></td><td><code>/v1/models</code></td><td>List models &mdash; OpenAI-compatible format</td></tr>
        <tr><td><span class="method POST">POST</span></td><td><code>/chat</code></td><td>Simple chat &mdash; returns clean <code>{ model, message }</code></td></tr>
        <tr><td><span class="method POST">POST</span></td><td><code>/v1/chat/completions</code></td><td>Chat completions &mdash; full OpenAI-compatible response with streaming support</td></tr>
      </tbody>
    </table>

    <div class="section-hd">POST /chat &mdash; Simple Chat</div>
    <pre id="ex1"><span style="color:#6bb5ff">curl</span> -X POST <span style="color:#ce9178">http://127.0.0.1:3100/chat</span> \\
  -H <span style="color:#ce9178">"Content-Type: application/json"</span> \\
  -d <span style="color:#ce9178">'{"messages": [{"role": "user", "content": "Explain async/await in JS"}]}'</span><button class="copy-btn" data-copy="ex1"">Copy</button></pre>

    <div class="section-hd">POST /v1/chat/completions &mdash; Non-streaming</div>
    <pre id="ex2"><span style="color:#6bb5ff">curl</span> -X POST <span style="color:#ce9178">http://127.0.0.1:3100/v1/chat/completions</span> \\
  -H <span style="color:#ce9178">"Content-Type: application/json"</span> \\
  -d <span style="color:#ce9178">'{"model": "copilot/gpt-4o", "messages": [{"role": "user", "content": "Hello"}]}'</span><button class="copy-btn" data-copy="ex2"">Copy</button></pre>

    <div class="section-hd">POST /v1/chat/completions &mdash; Streaming (SSE)</div>
    <pre id="ex3"><span style="color:#6bb5ff">curl</span> -X POST <span style="color:#ce9178">http://127.0.0.1:3100/v1/chat/completions</span> \\
  -H <span style="color:#ce9178">"Content-Type: application/json"</span> \\
  -d <span style="color:#ce9178">'{"model": "copilot/gpt-4o", "stream": true, "messages": [{"role": "user", "content": "Hello"}]}'</span><button class="copy-btn" data-copy="ex3"">Copy</button></pre>

    <div class="section-hd">Python (OpenAI SDK)</div>
    <pre id="ex4"><span style="color:#c586c0">from</span> openai <span style="color:#c586c0">import</span> OpenAI

client = OpenAI(
    base_url=<span style="color:#ce9178">"http://127.0.0.1:3100/v1"</span>,
    api_key=<span style="color:#ce9178">"not-needed"</span>
)

response = client.chat.completions.create(
    model=<span style="color:#ce9178">"copilot/gpt-4o"</span>,
    messages=[{<span style="color:#ce9178">"role"</span>: <span style="color:#ce9178">"user"</span>, <span style="color:#ce9178">"content"</span>: <span style="color:#ce9178">"Hello!"</span>}]
)
<span style="color:#4ec9b0">print</span>(response.choices[<span style="color:#b5cea8">0</span>].message.content)<button class="copy-btn" data-copy="ex4"">Copy</button></pre>

    <div class="section-hd">JavaScript (OpenAI SDK)</div>
    <pre id="ex5"><span style="color:#c586c0">import</span> OpenAI <span style="color:#c586c0">from</span> <span style="color:#ce9178">"openai"</span>;

<span style="color:#c586c0">const</span> client = <span style="color:#c586c0">new</span> OpenAI({
  baseURL: <span style="color:#ce9178">"http://127.0.0.1:3100/v1"</span>,
  apiKey: <span style="color:#ce9178">"not-needed"</span>,
});

<span style="color:#c586c0">const</span> res = <span style="color:#c586c0">await</span> client.chat.completions.create({
  model: <span style="color:#ce9178">"copilot/gpt-4o"</span>,
  messages: [{ role: <span style="color:#ce9178">"user"</span>, content: <span style="color:#ce9178">"Hello!"</span> }],
});
console.log(res.choices[<span style="color:#b5cea8">0</span>].message.content);<button class="copy-btn" data-copy="ex5"">Copy</button></pre>
  </div>

  <!-- SETTINGS -->
  <div class="tab-panel" id="tab-settings">
    <div class="page-title">Settings</div>
    <div class="page-sub">Configure the Copilot LM API server. Save settings, then restart to apply port/host changes.</div>

    <div class="settings-grid">
      <div class="settings-group">
        <h3>&#x1F5A7; Server</h3>
        <div class="field">
          <label>Server URL</label>
          <div class="url-row">
            <input id="cfgUrl" readonly value="Loading...">
            <button class="sec" id="copyUrlBtn" style="padding:8px 12px">&#x29C5; Copy</button>
          </div>
        </div>
        <div class="field"><label>Port</label><input id="cfgPort" type="number" min="1024" max="65535" value="3100"></div>
        <div class="field"><label>Host</label><input id="cfgHost" value="127.0.0.1"></div>
        <div class="toggle-row">
          <input type="checkbox" id="cfgAutoStart">
          <label for="cfgAutoStart">Auto-start server on VSCode launch</label>
        </div>
      </div>

      <div class="settings-group">
        <h3>&#x1F9E0; Default Model</h3>
        <div class="field">
          <label>Default Model (empty = auto-select best available)</label>
          <select id="cfgModel"><option value="">Auto-select</option></select>
        </div>
        <div class="field"><label>Available Models</label><input id="cfgModelCount" readonly value="—"></div>
        <div style="font-size:11px;color:var(--fg2);margin-top:8px;line-height:1.6">
          The selected model is used for all API requests by default.<br>
          Callers can still override it per-request via the <code>model</code> field.
        </div>
      </div>

      <div class="settings-group">
        <h3>&#x1F4BE; Save &amp; Control</h3>
        <div style="font-size:12px;color:var(--fg2);margin-bottom:14px;line-height:1.6">
          Port/host changes require a restart.<br>
          Model and auto-start apply immediately after Save.
        </div>
        <div class="ctrl-row">
          <button id="saveSettingsBtn">&#x2714; Save Settings</button>
          <button class="sec" id="restartBtn">&#x21BA; Restart Server</button>
          <button class="danger" id="stopBtn">&#x25A0; Stop Server</button>
        </div>
        <div id="settingsMsg" style="display:none"></div>
      </div>

      <div class="settings-group">
        <h3>&#x2139;&#xFE0F; Status</h3>
        <div class="field"><label>Server Status</label><input id="cfgStatus" readonly value="Running" style="color:#4ec9b0"></div>
        <div style="font-size:12px;color:var(--fg2);margin-top:8px;line-height:1.8">
          No API key needed to call this server.<br><br>
          GitHub/GitLab tokens are stored in VSCode's SecretStorage.<br>
          <code>Cmd+Shift+P</code> &rarr; <code>PR Monitor: Open Dashboard</code>
        </div>
      </div>
    </div>
  </div>

</div>

<script src="/ui.js"></script>
</body>
</html>`;
}
function getWebUIScript() {
    return `document.addEventListener('DOMContentLoaded', function() {
  var port = document.body.dataset.port || '3100';
  var origin = 'http://127.0.0.1:' + port;
  var chatHistory = [];
  var modelsLoaded = false;

  // ── Inject dynamic values ──────────────────────────────
  document.getElementById('portNum').textContent = port;
  document.getElementById('homePort').textContent = origin;
  document.getElementById('baseUrl').textContent = '127.0.0.1:' + port;
  document.getElementById('ob5url').textContent = origin + '/v1';
  document.getElementById('docsBase').textContent = origin + '/v1';
  document.getElementById('cfgUrl').value = origin;
  document.getElementById('cfgPort').value = port;

  // ── Tab switching ──────────────────────────────────────
  function switchTab(name) {
    document.querySelectorAll('.tab-panel').forEach(function(p) {
      p.classList.remove('active');
    });
    document.querySelectorAll('.nav-btn').forEach(function(b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === name);
    });
    var panel = document.getElementById('tab-' + name);
    if (panel) panel.classList.add('active');
    if (!modelsLoaded) loadModels();
    if (name === 'settings') loadSettings();
  }

  document.querySelectorAll('.nav-btn[data-tab]').forEach(function(btn) {
    btn.addEventListener('click', function() {
      switchTab(btn.getAttribute('data-tab'));
    });
  });

  document.querySelectorAll('a[data-goto]').forEach(function(a) {
    a.addEventListener('click', function(e) {
      e.preventDefault();
      switchTab(a.getAttribute('data-goto'));
    });
  });

  // ── Copy buttons ───────────────────────────────────────
  document.addEventListener('click', function(e) {
    var btn = e.target.closest('[data-copy]');
    if (!btn) return;
    var id = btn.getAttribute('data-copy');
    var el = document.getElementById(id);
    if (!el) return;
    var text = el.innerText.replace(/Copy$/, '').trim();
    navigator.clipboard.writeText(text).catch(function() {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    });
    btn.textContent = 'Copied!';
    setTimeout(function() { btn.textContent = 'Copy'; }, 1500);
  });

  // ── Model loading ──────────────────────────────────────
  function loadModels() {
    if (modelsLoaded) return;
    fetch(origin + '/models')
      .then(function(r) { return r.json(); })
      .then(function(data) {
        modelsLoaded = true;
        var models = data.models || [];
        document.getElementById('modelCount').textContent = models.length;
        document.getElementById('cfgModelCount').value = models.length + ' available';

        var sel = document.getElementById('chatModel');
        sel.innerHTML = '<option value="">Auto-select</option>';
        var cfgSel = document.getElementById('cfgModel');
        cfgSel.innerHTML = '<option value="">Auto-select</option>';
        models.forEach(function(m) {
          var o1 = document.createElement('option');
          o1.value = m.id; o1.textContent = m.id;
          sel.appendChild(o1);
          var o2 = document.createElement('option');
          o2.value = m.id; o2.textContent = m.id;
          cfgSel.appendChild(o2);
        });

        var grid = document.getElementById('modelGrid');
        if (models.length === 0) {
          grid.innerHTML = '<div style="color:#f44747;font-size:13px">No models found. Make sure GitHub Copilot is installed and signed in.</div>';
          return;
        }
        grid.innerHTML = '';
        models.forEach(function(m) {
          var card = document.createElement('div');
          card.className = 'model-card';
          card.id = 'mc-' + m.id.replace(/\//g, '-');
          card.innerHTML =
            '<div class="model-name">' + m.id + '</div>' +
            '<div class="model-meta">Vendor: ' + m.vendor + '<br>Family: ' + m.family +
            '<br>Version: ' + m.version + '<br>Max tokens: ' + (m.maxInputTokens || '—') + '</div>' +
            '<span class="model-badge">' + m.vendor + '</span>';
          card.addEventListener('click', function() {
            document.querySelectorAll('.model-card').forEach(function(c) { c.classList.remove('sel'); });
            card.classList.add('sel');
            document.getElementById('chatModel').value = m.id;
            switchTab('chat');
          });
          grid.appendChild(card);
        });
      })
      .catch(function() {
        document.getElementById('modelGrid').innerHTML =
          '<div class="loading">Could not load models. Is Copilot signed in?</div>';
      });
  }

  // ── Chat helpers ───────────────────────────────────────
  function appendMsg(role, text) {
    var box = document.getElementById('chatBox');
    var div = document.createElement('div');
    div.className = 'msg ' + role;
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
    return div;
  }

  function sendChat() {
    var input = document.getElementById('chatInput');
    var text = input.value.trim();
    if (!text) return;
    input.value = '';
    input.style.height = '44px';

    var sys = document.getElementById('sysPrompt').value.trim();
    appendMsg('user', text);
    chatHistory.push({ role: 'user', content: text });

    var messages = chatHistory.slice();
    if (sys) messages = [{ role: 'system', content: sys }].concat(messages);

    var model = document.getElementById('chatModel').value;
    var body = { messages: messages };
    if (model) body.model = model;

    var btn = document.getElementById('sendBtn');
    btn.disabled = true;
    btn.textContent = '...';

    var aiDiv = appendMsg('assistant', 'Thinking...');
    aiDiv.className = 'msg assistant thinking';

    fetch(origin + '/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      var reply = (data.message && data.message.content) ? data.message.content : JSON.stringify(data);
      aiDiv.className = 'msg assistant';
      aiDiv.textContent = reply;
      chatHistory.push({ role: 'assistant', content: reply });
      document.getElementById('chatBox').scrollTop = 999999;
    })
    .catch(function(err) {
      aiDiv.className = 'msg assistant';
      aiDiv.textContent = 'Error: ' + err.message;
    })
    .finally(function() {
      btn.disabled = false;
      btn.textContent = 'Send';
    });
  }

  document.getElementById('sendBtn').addEventListener('click', sendChat);
  document.getElementById('clearBtn').addEventListener('click', function() {
    chatHistory = [];
    document.getElementById('chatBox').innerHTML =
      '<div class="msg system">Chat cleared — start a new conversation</div>';
  });
  document.getElementById('chatInput').addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
    this.style.height = 'auto';
    this.style.height = Math.min(this.scrollHeight, 120) + 'px';
  });

  // ── Settings ───────────────────────────────────────────
  function showSettingsMsg(text, isErr) {
    var el = document.getElementById('settingsMsg');
    el.textContent = text;
    el.className = 'settings-msg ' + (isErr ? 'err' : 'ok');
    el.style.display = 'block';
    if (!isErr) setTimeout(function() { el.style.display = 'none'; }, 3000);
  }

  function loadSettings() {
    fetch(origin + '/api/settings')
      .then(function(r) { return r.json(); })
      .then(function(s) {
        document.getElementById('cfgPort').value = s.port;
        document.getElementById('cfgHost').value = s.host;
        document.getElementById('cfgAutoStart').checked = !!s.autoStart;
        document.getElementById('cfgStatus').value = 'Running';
        document.getElementById('cfgStatus').style.color = '#4ec9b0';
        var sel = document.getElementById('cfgModel');
        sel.value = s.selectedModel || '';
      })
      .catch(function() {
        document.getElementById('cfgStatus').value = 'Unavailable';
        document.getElementById('cfgStatus').style.color = 'var(--red)';
      });
  }

  document.getElementById('saveSettingsBtn').addEventListener('click', function() {
    var patch = {
      port: parseInt(document.getElementById('cfgPort').value, 10),
      host: document.getElementById('cfgHost').value.trim(),
      autoStart: document.getElementById('cfgAutoStart').checked,
      selectedModel: document.getElementById('cfgModel').value
    };
    fetch(origin + '/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    })
    .then(function(r) { return r.json(); })
    .then(function(d) {
      if (d.ok) showSettingsMsg('Settings saved. Restart the server to apply port/host changes.', false);
      else showSettingsMsg(d.error ? d.error.message : 'Failed to save.', true);
    })
    .catch(function(err) { showSettingsMsg('Error: ' + err.message, true); });
  });

  document.getElementById('copyUrlBtn').addEventListener('click', function() {
    var url = document.getElementById('cfgUrl').value;
    navigator.clipboard.writeText(url).catch(function() {
      var ta = document.createElement('textarea');
      ta.value = url; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
    });
    this.textContent = 'Copied!';
    var btn = this;
    setTimeout(function() { btn.textContent = '\\u29C5 Copy'; }, 1500);
  });

  document.getElementById('stopBtn').addEventListener('click', function() {
    if (!confirm('Stop the Copilot LM API server?')) return;
    fetch(origin + '/api/server/stop', { method: 'POST' })
      .then(function() {
        document.getElementById('cfgStatus').value = 'Stopped';
        document.getElementById('cfgStatus').style.color = 'var(--red)';
        showSettingsMsg('Server stopped. Use the VSCode status bar to restart.', false);
      })
      .catch(function(err) { showSettingsMsg('Error: ' + err.message, true); });
  });

  document.getElementById('restartBtn').addEventListener('click', function() {
    var port = parseInt(document.getElementById('cfgPort').value, 10);
    var host = document.getElementById('cfgHost').value.trim();
    var newOrigin = 'http://127.0.0.1:' + port;
    fetch(origin + '/api/server/restart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ port: port, host: host })
    })
    .then(function(r) { return r.json(); })
    .then(function(d) {
      if (!d.ok) { showSettingsMsg('Restart failed.', true); return; }
      showSettingsMsg('Restarting... reconnecting to ' + newOrigin, false);
      origin = newOrigin;
      document.getElementById('cfgUrl').value = newOrigin;
      document.getElementById('portNum').textContent = String(port);
      document.getElementById('homePort').textContent = newOrigin;
      document.getElementById('baseUrl').textContent = '127.0.0.1:' + port;
      document.getElementById('ob5url').textContent = newOrigin + '/v1';
      document.getElementById('docsBase').textContent = newOrigin + '/v1';
      document.getElementById('cfgPort').value = String(port);
      modelsLoaded = false;
      setTimeout(function() { loadModels(); loadSettings(); }, 2000);
    })
    .catch(function(err) { showSettingsMsg('Error: ' + err.message, true); });
  });

  // Initial load
  loadModels();
});
`;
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
