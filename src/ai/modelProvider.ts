import * as vscode from 'vscode';
import { getSettings } from '../config';
import { Logger } from '../ui/logger';

const FAST_MODEL = /mini|flash|haiku|small|lite|nano|fast/i;
const CACHE_MS = 30_000;

/**
 * Finds a chat model (GitHub Copilot or any other provider registered with
 * VS Code) and backs off politely when it is unavailable, denied or rate
 * limited. Callers fall back to offline analysis whenever acquire() is empty.
 */
export class ModelProvider implements vscode.Disposable {
  private cached: { model: vscode.LanguageModelChat; at: number } | undefined;
  private disabledUntil = 0;
  private disabledReason = '';
  private failures = 0;
  private readonly emitter = new vscode.EventEmitter<void>();
  private readonly subscription: vscode.Disposable | undefined;
  readonly onDidChange = this.emitter.event;

  constructor(private readonly log: Logger) {
    this.subscription = vscode.lm?.onDidChangeChatModels?.(() => {
      this.cached = undefined;
      this.emitter.fire();
    });
  }

  /** True when the VS Code build has the language model API at all. */
  get supported(): boolean {
    return typeof vscode.lm?.selectChatModels === 'function';
  }

  /** True when we may try to use an AI model right now. */
  canTry(): boolean {
    return getSettings().useAI && this.supported && Date.now() >= this.disabledUntil;
  }

  async acquire(): Promise<vscode.LanguageModelChat | undefined> {
    if (!this.canTry()) {
      return undefined;
    }
    if (this.cached && Date.now() - this.cached.at < CACHE_MS) {
      return this.cached.model;
    }
    try {
      const preferred = getSettings().modelFamily;
      let models = preferred ? await vscode.lm.selectChatModels({ family: preferred }) : [];
      if (models.length === 0) {
        models = await vscode.lm.selectChatModels();
      }
      const model = models.find((m) => FAST_MODEL.test(m.family) || FAST_MODEL.test(m.name)) ?? models[0];
      if (!model) {
        return undefined;
      }
      this.cached = { model, at: Date.now() };
      this.emitter.fire();
      return model;
    } catch (err) {
      this.reportFailure(err);
      return undefined;
    }
  }

  reportSuccess(): void {
    this.failures = 0;
  }

  reportFailure(err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    let pauseMs = 0;
    let reason = message;
    if (err instanceof vscode.LanguageModelError && err.code === 'NoPermissions') {
      pauseMs = 30 * 60_000;
      reason = 'model access was not granted';
    } else if (err instanceof vscode.LanguageModelError && (err.code === 'Blocked' || err.code === 'NotFound')) {
      pauseMs = 5 * 60_000;
    } else if (/quota|rate|limit|429/i.test(message)) {
      pauseMs = 10 * 60_000;
      reason = 'rate limit or quota reached';
    } else if (++this.failures >= 3) {
      pauseMs = 2 * 60_000;
      this.failures = 0;
    }
    this.log.info(`AI request failed: ${message}`);
    if (pauseMs > 0) {
      this.disabledUntil = Date.now() + pauseMs;
      this.disabledReason = reason;
      this.cached = undefined;
      this.log.info(`Using offline analysis for ${Math.round(pauseMs / 60000)} min (${reason}).`);
      this.emitter.fire();
    }
  }

  /** Forget back-off state, for example after the user picks a model. */
  reset(): void {
    this.disabledUntil = 0;
    this.disabledReason = '';
    this.failures = 0;
    this.cached = undefined;
    this.emitter.fire();
  }

  /** Human readable state for the status bar tooltip. */
  describe(): string {
    if (!getSettings().useAI) {
      return 'Offline analysis (AI turned off in settings)';
    }
    if (!this.supported) {
      return 'Offline analysis (this editor has no chat model API)';
    }
    if (Date.now() < this.disabledUntil) {
      return `Offline analysis (${this.disabledReason})`;
    }
    if (this.cached) {
      return `AI model: ${this.cached.model.name}`;
    }
    return 'AI model: automatic (falls back to offline analysis)';
  }

  dispose(): void {
    this.subscription?.dispose();
    this.emitter.dispose();
  }
}
