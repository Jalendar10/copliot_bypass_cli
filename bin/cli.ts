import { AuthManager } from "../src/standalone/auth";
import { SettingsManager } from "../src/standalone/settings";
import { CopilotClient } from "../src/standalone/copilot";
import { StandaloneServer } from "../src/standalone/server";
import { exec } from "child_process";

// ── Parse CLI args ─────────────────────────────────────────
const args = process.argv.slice(2);

function flag(name: string): boolean {
  return args.includes(`--${name}`);
}
function option(name: string, fallback?: string): string | undefined {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] : fallback;
}

if (flag("help") || flag("h")) {
  console.log(`
  copilot-lm-api — GitHub Copilot as a local OpenAI-compatible REST API

  Usage:
    copilot-lm-api [options]

  Options:
    --port <port>    Port to listen on  (default: 3100)
    --host <host>    Host to bind to    (default: 127.0.0.1)
    --no-browser     Don't open browser automatically
    --auth           Force re-authentication with GitHub
    --logout         Remove saved credentials
    --help           Show this message
  `);
  process.exit(0);
}

function openBrowser(url: string): void {
  const cmd =
    process.platform === "darwin" ? `open "${url}"` :
    process.platform === "win32"  ? `start "" "${url}"` :
                                    `xdg-open "${url}"`;
  exec(cmd, (err) => { if (err) console.error("[browser]", err.message); });
}

async function main(): Promise<void> {
  const auth = new AuthManager();
  const settings = new SettingsManager();

  // ── Logout ──────────────────────────────────────────────
  if (flag("logout")) {
    auth.logout();
    process.exit(0);
  }

  // ── Load saved settings ─────────────────────────────────
  settings.load();
  const saved = settings.getSettings();
  const port = parseInt(option("port") ?? String(saved.port), 10);
  const host = option("host") ?? saved.host;

  // ── Authentication ──────────────────────────────────────
  const hasAuth = auth.load();

  if (flag("auth") || !hasAuth) {
    if (!flag("auth") && !hasAuth) {
      console.log("\x1b[33mNo saved credentials found. Starting authentication...\x1b[0m");
    }
    try {
      await auth.runDeviceFlow();
    } catch (err: unknown) {
      console.error("\x1b[31mAuthentication failed:\x1b[0m", (err as Error).message);
      process.exit(1);
    }
  }

  // ── Validate token ───────────────────────────────────────
  try {
    await auth.getCopilotToken();
  } catch (err: unknown) {
    console.error("\x1b[31mToken error:\x1b[0m", (err as Error).message);
    process.exit(1);
  }

  // ── Start server ─────────────────────────────────────────
  const client = new CopilotClient(auth);
  const server = new StandaloneServer(client, settings);

  try {
    await server.start(host, port);
  } catch (err: unknown) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === "EADDRINUSE") {
      console.error(`\x1b[31mPort ${port} is already in use. Use --port <other> to pick a different port.\x1b[0m`);
    } else {
      console.error("\x1b[31mFailed to start server:\x1b[0m", e.message);
    }
    process.exit(1);
  }

  const url = `http://${host === "0.0.0.0" ? "127.0.0.1" : host}:${port}`;

  console.log(`\n  \x1b[36m🤖 Copilot LM API\x1b[0m  \x1b[32m● running\x1b[0m`);
  console.log(`  \x1b[1mWeb UI:\x1b[0m  ${url}`);
  console.log(`  \x1b[1mAPI:   \x1b[0m  ${url}/v1`);
  console.log(`\n  Press Ctrl+C to stop.\n`);

  if (!flag("no-browser")) {
    setTimeout(() => openBrowser(url), 800);
  }

  // ── Graceful shutdown ────────────────────────────────────
  const shutdown = (): void => {
    console.log("\n  Shutting down...");
    server.stop();
    process.exit(0);
  };
  process.on("SIGINT",  shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err: unknown) => {
  console.error("\x1b[31mUnexpected error:\x1b[0m", (err as Error).message);
  process.exit(1);
});
