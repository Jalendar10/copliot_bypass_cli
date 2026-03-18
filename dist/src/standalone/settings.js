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
exports.SettingsManager = void 0;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
const CONFIG_DIR = path.join(os.homedir(), ".copilot-lm-api");
const SETTINGS_FILE = path.join(CONFIG_DIR, "settings.json");
const DEFAULTS = {
    port: 3100,
    host: "127.0.0.1",
    autoStart: true,
    selectedModel: "",
};
class SettingsManager {
    settings = { ...DEFAULTS };
    load() {
        try {
            const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf-8"));
            this.settings = { ...DEFAULTS, ...raw };
        }
        catch {
            this.settings = { ...DEFAULTS };
        }
    }
    getSettings() {
        return { ...this.settings };
    }
    saveSettings(patch) {
        if (patch.port !== undefined)
            this.settings.port = patch.port;
        if (patch.host !== undefined)
            this.settings.host = patch.host;
        if (patch.autoStart !== undefined)
            this.settings.autoStart = patch.autoStart;
        if (patch.selectedModel !== undefined)
            this.settings.selectedModel = patch.selectedModel;
        fs.mkdirSync(CONFIG_DIR, { recursive: true });
        fs.writeFileSync(SETTINGS_FILE, JSON.stringify(this.settings, null, 2), "utf-8");
    }
}
exports.SettingsManager = SettingsManager;
