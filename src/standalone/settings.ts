import * as fs from "fs";
import * as path from "path";
import * as os from "os";

const CONFIG_DIR = path.join(os.homedir(), ".copilot-lm-api");
const SETTINGS_FILE = path.join(CONFIG_DIR, "settings.json");

export interface StandaloneSettings {
  port: number;
  host: string;
  autoStart: boolean;
  selectedModel: string;
}

const DEFAULTS: StandaloneSettings = {
  port: 3100,
  host: "127.0.0.1",
  autoStart: true,
  selectedModel: "",
};

export class SettingsManager {
  private settings: StandaloneSettings = { ...DEFAULTS };

  load(): void {
    try {
      const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf-8")) as Partial<StandaloneSettings>;
      this.settings = { ...DEFAULTS, ...raw };
    } catch {
      this.settings = { ...DEFAULTS };
    }
  }

  getSettings(): StandaloneSettings {
    return { ...this.settings };
  }

  saveSettings(patch: Partial<StandaloneSettings>): void {
    if (patch.port !== undefined)          this.settings.port = patch.port;
    if (patch.host !== undefined)          this.settings.host = patch.host;
    if (patch.autoStart !== undefined)     this.settings.autoStart = patch.autoStart;
    if (patch.selectedModel !== undefined) this.settings.selectedModel = patch.selectedModel;

    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(this.settings, null, 2), "utf-8");
  }
}
