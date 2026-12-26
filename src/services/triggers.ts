import * as vscode from 'vscode';
import { ModelProvider } from '../ai/modelProvider';
import { getSettings } from '../config';
import { CONFIG_SECTION, SAVE_DEBOUNCE_MS, STARTUP_DELAY_MS, VIEW_DELAY_MS } from '../constants';
import { StatusBar } from '../ui/statusBar';
import { Annotator, Reason } from './annotator';
import { scanFolders, ScanDeps } from './bulkScan';
import { Logger } from '../ui/logger';

/**
 * Decides *when* to annotate: when you look at a file, when you save or create
 * one, when settings or models change, and once shortly after startup.
 */
export class Triggers implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private viewTimer: ReturnType<typeof setTimeout> | undefined;
  private startupTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly running = new Set<vscode.CancellationTokenSource>();

  constructor(
    private readonly annotator: Annotator,
    private readonly models: ModelProvider,
    private readonly status: StatusBar,
    private readonly log: Logger,
    private readonly scanDeps: ScanDeps
  ) {}

  start(): void {
    this.annotator.onRerun((uri) => this.schedule(uri, 'save'));

    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((editor) => this.onActive(editor)),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        if (!this.annotator.isSelfSave(doc.uri) && getSettings().annotateOnSave) {
          this.schedule(doc.uri, 'save');
        }
      }),
      vscode.workspace.onDidCreateFiles((event) => {
        if (getSettings().annotateOnSave) {
          event.files.forEach((uri) => this.schedule(uri, 'create'));
        }
      }),
      this.models.onDidChange(() => {
        this.status.refresh();
        this.onActive(vscode.window.activeTextEditor);
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(CONFIG_SECTION)) {
          this.status.refresh();
          this.onActive(vscode.window.activeTextEditor);
        }
      })
    );

    this.startupTimer = setTimeout(() => {
      this.log.info(`Ready. ${this.models.describe()}.`);
      const settings = getSettings();
      if (settings.enabled && settings.annotateOnView) {
        vscode.window.visibleTextEditors.forEach((editor, index) => {
          setTimeout(() => this.schedule(editor.document.uri, 'view', 0), index * 400);
        });
      }
      if (settings.enabled && settings.scanOnStartup) {
        void scanFolders(this.scanDeps, (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri), 'annotate', false);
      }
    }, STARTUP_DELAY_MS);
  }

  private onActive(editor: vscode.TextEditor | undefined): void {
    if (this.viewTimer) {
      clearTimeout(this.viewTimer);
      this.viewTimer = undefined;
    }
    const settings = getSettings();
    if (!editor || !settings.enabled || !settings.annotateOnView || editor.document.uri.scheme !== 'file') {
      return;
    }
    this.viewTimer = setTimeout(() => this.run(editor.document.uri, 'view'), VIEW_DELAY_MS);
  }

  private schedule(uri: vscode.Uri, reason: Reason, delay = SAVE_DEBOUNCE_MS): void {
    const id = uri.toString();
    const previous = this.saveTimers.get(id);
    if (previous) {
      clearTimeout(previous);
    }
    this.saveTimers.set(
      id,
      setTimeout(() => {
        this.saveTimers.delete(id);
        this.run(uri, reason);
      }, delay)
    );
  }

  private run(uri: vscode.Uri, reason: Reason): void {
    const cts = new vscode.CancellationTokenSource();
    this.running.add(cts);
    void this.annotator.annotate(uri, cts.token, reason).finally(() => {
      this.running.delete(cts);
      cts.dispose();
    });
  }

  dispose(): void {
    [this.viewTimer, this.startupTimer, ...this.saveTimers.values()].forEach((timer) => timer && clearTimeout(timer));
    this.saveTimers.clear();
    this.running.forEach((cts) => {
      cts.cancel();
      cts.dispose();
    });
    this.disposables.forEach((d) => d.dispose());
  }
}
