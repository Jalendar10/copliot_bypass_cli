import * as https from "https";
import * as http from "http";
import { AuthManager } from "./auth";

export interface CopilotModel {
  id: string;
  vendor: string;
  family: string;
  version: string;
  maxInputTokens: number;
}

export interface CopilotMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface CopilotChatRequest {
  model?: string;
  messages: CopilotMessage[];
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
}

export class CopilotClient {
  constructor(private auth: AuthManager) {}

  async listModels(): Promise<CopilotModel[]> {
    const token = await this.auth.getCopilotToken();
    const res = await this.get("/models", token);

    const data = JSON.parse(res) as {
      data?: Array<{
        id: string;
        capabilities?: { limits?: { max_prompt_tokens?: number } };
      }>;
    };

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
  async *chat(
    body: CopilotChatRequest,
    signal: AbortSignal
  ): AsyncGenerator<string, void, unknown> {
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

  private async *streamRequest(
    path: string,
    token: string,
    payload: string,
    signal: AbortSignal
  ): AsyncGenerator<string, void, unknown> {
    const response = await new Promise<http.IncomingMessage>((resolve, reject) => {
      const req = https.request(
        {
          hostname: "api.githubcopilot.com",
          path,
          method: "POST",
          headers: {
            ...this.headers(token),
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload),
          },
        },
        resolve
      );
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
      if (signal.aborted) return;
      buf += (chunk as Buffer).toString("utf-8");
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const raw = line.slice(6).trim();
        if (raw === "[DONE]") return;
        try {
          const evt = JSON.parse(raw) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const content = evt.choices?.[0]?.delta?.content;
          if (typeof content === "string" && content) yield content;
        } catch {
          // skip malformed SSE line
        }
      }
    }
  }

  private async get(path: string, token: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: "api.githubcopilot.com",
          path,
          method: "GET",
          headers: this.headers(token),
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
          res.on("error", reject);
        }
      );
      req.on("error", reject);
      req.end();
    });
  }

  private headers(token: string): Record<string, string> {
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

function readFull(res: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    res.on("data", (c: Buffer) => chunks.push(c));
    res.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    res.on("error", reject);
  });
}
