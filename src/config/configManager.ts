import * as vscode from "vscode";
import type { Platform } from "../types/index";

export class ConfigManager {
  constructor(private ctx: vscode.ExtensionContext) {}

  async getToken(platform: Platform, repoId: string): Promise<string | undefined> {
    return this.ctx.secrets.get(`pr-monitor.token.${platform}.${repoId}`);
  }

  async setToken(platform: Platform, repoId: string, token: string): Promise<void> {
    await this.ctx.secrets.store(`pr-monitor.token.${platform}.${repoId}`, token);
  }

  async deleteToken(platform: Platform, repoId: string): Promise<void> {
    await this.ctx.secrets.delete(`pr-monitor.token.${platform}.${repoId}`);
  }

  async listAvailableModels(): Promise<string[]> {
    try {
      const models = await vscode.lm.selectChatModels();
      return models.map((m) => `${m.vendor}/${m.family}`);
    } catch {
      return [];
    }
  }
}
