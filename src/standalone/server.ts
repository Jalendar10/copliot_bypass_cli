import * as http from "http";
import { CopilotClient, CopilotChatRequest } from "./copilot";
import { SettingsManager } from "./settings";
import { getWebUI, getWebUIScript } from "../webui";

interface ChatMessage { role: "user" | "assistant" | "system"; content: string; }
interface ChatRequest  { model?: string; messages: ChatMessage[]; stream?: boolean; temperature?: number; max_tokens?: number; }

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body, null, 2);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(json), ...corsHeaders() });
  res.end(json);
}

function sendError(res: http.ServerResponse, status: number, message: string): void {
  sendJson(res, status, { error: { message, code: status } });
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

async function handleRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  client: CopilotClient,
  settings: SettingsManager,
  onStop: () => void,
  onRestart: (port: number, host: string) => Promise<void>
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const method = req.method?.toUpperCase() ?? "GET";

  // Per-request cancellation: abort upstream Copilot call when client disconnects
  const ac = new AbortController();
  req.on("close", () => { if (!res.writableEnded) ac.abort(); });

  if (method === "OPTIONS") {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }

  // ── GET /  ────────────────────────────────────────────────
  if (method === "GET" && url.pathname === "/") {
    const port = (req.socket as { localPort?: number }).localPort ?? 3100;
    const html = getWebUI(port);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": Buffer.byteLength(html) });
    res.end(html);
    return;
  }

  // ── GET /ui.js ────────────────────────────────────────────
  if (method === "GET" && url.pathname === "/ui.js") {
    const js = getWebUIScript();
    res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Content-Length": Buffer.byteLength(js), ...corsHeaders() });
    res.end(js);
    return;
  }

  // ── GET /models ───────────────────────────────────────────
  if (method === "GET" && url.pathname === "/models") {
    try {
      const models = await client.listModels();
      sendJson(res, 200, { models });
    } catch (err: unknown) { sendError(res, 500, (err as Error).message); }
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
    } catch (err: unknown) { sendError(res, 500, (err as Error).message); }
    return;
  }

  // ── POST /chat — simple, non-streaming ───────────────────
  if (method === "POST" && url.pathname === "/chat") {
    let body: ChatRequest;
    try { body = JSON.parse(await readBody(req)) as ChatRequest; }
    catch { return sendError(res, 400, "Invalid JSON body"); }
    if (!body.messages?.length) return sendError(res, 400, "messages array is required");

    const req2 = buildCopilotRequest(body, settings);
    try {
      let reply = "";
      for await (const chunk of client.chat(req2, ac.signal)) reply += chunk;
      sendJson(res, 200, { model: req2.model, message: { role: "assistant", content: reply } });
    } catch (err: unknown) { sendError(res, 500, (err as Error).message); }
    return;
  }

  // ── POST /v1/chat/completions — OpenAI-compatible ─────────
  if (method === "POST" && url.pathname === "/v1/chat/completions") {
    let body: ChatRequest;
    try { body = JSON.parse(await readBody(req)) as ChatRequest; }
    catch { return sendError(res, 400, "Invalid JSON body"); }
    if (!body.messages?.length) return sendError(res, 400, "messages array is required");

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
      } catch (err: unknown) {
        res.write(`data: ${JSON.stringify({ error: { message: (err as Error).message, type: "server_error" } })}\n\n`);
      }
      res.end();
    } else {
      try {
        let fullText = "";
        for await (const chunk of client.chat(req2, ac.signal)) fullText += chunk;
        const promptTokens  = Math.ceil(body.messages.reduce((n, m) => n + m.content.length, 0) / 4);
        const completionTokens = Math.ceil(fullText.length / 4);
        sendJson(res, 200, {
          id: completionId, object: "chat.completion", created, model: req2.model,
          choices: [{ index: 0, message: { role: "assistant", content: fullText }, finish_reason: "stop" }],
          usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens },
        });
      } catch (err: unknown) { sendError(res, 500, (err as Error).message); }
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
      const patch = JSON.parse(await readBody(req)) as Record<string, unknown>;
      settings.saveSettings(patch);
      sendJson(res, 200, { ok: true, settings: settings.getSettings() });
    } catch (err: unknown) { sendError(res, 400, (err as Error).message); }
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
      const body = raw ? JSON.parse(raw) as { port?: number; host?: string } : {};
      const cur = settings.getSettings();
      const port = typeof body.port === "number" ? body.port : cur.port;
      const host = typeof body.host === "string" ? body.host : cur.host;
      sendJson(res, 200, { ok: true, port, host });
      setImmediate(() => void onRestart(port, host));
    } catch (err: unknown) { sendError(res, 400, (err as Error).message); }
    return;
  }

  sendError(res, 404, `Route not found: ${method} ${url.pathname}`);
}

function buildCopilotRequest(body: ChatRequest, settings: SettingsManager): CopilotChatRequest {
  const defaultModel = settings.getSettings().selectedModel;
  return {
    model: body.model || defaultModel || "gpt-4o",
    messages: body.messages,
    temperature: body.temperature,
    max_tokens: body.max_tokens,
  };
}

export class StandaloneServer {
  private server: http.Server | null = null;

  constructor(private client: CopilotClient, private settings: SettingsManager) {}

  async start(host: string, port: number): Promise<void> {
    if (this.server) throw new Error("Server already running");

    this.server = http.createServer((req, res) => {
      handleRequest(req, res, this.client, this.settings,
        () => { this.stop(); process.exit(0); },
        async (p, h) => { this.stop(); await this.start(h, p); }
      ).catch((err: unknown) => {
        console.error("[copilot-lm-api]", err);
        if (!res.headersSent) sendError(res, 500, "Internal server error");
      });
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.listen(port, host, resolve);
      this.server!.once("error", reject);
    });
  }

  stop(): void {
    this.server?.close();
    this.server = null;
  }

  isRunning(): boolean {
    return this.server?.listening ?? false;
  }
}
