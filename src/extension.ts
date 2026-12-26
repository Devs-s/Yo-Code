/**
 * yo code: entry point. Wires the pieces together; all real work lives in the
 * modules next to this file (see docs/ARCHITECTURE.md).
 */
import * as vscode from 'vscode';
import { ModelProvider } from './ai/modelProvider';
import { registerCommands } from './commands';
import { EXTENSION_NAME, WELCOME_KEY } from './constants';
import { getSettings } from './config';
import { setCustomLanguages } from './core/languages';
import { Annotator } from './services/annotator';
import { ScanDeps } from './services/bulkScan';
import { Updater } from './services/updater';
import { Triggers } from './services/triggers';
import { Logger } from './ui/logger';
import { StatusBar } from './ui/statusBar';

export function activate(context: vscode.ExtensionContext): void {
  const log = new Logger();
  const models = new ModelProvider(log);
  const status = new StatusBar(models);
  const annotator = new Annotator(log, models, status, context.workspaceState);
  const scan: ScanDeps = { context, models, log };
  const triggers = new Triggers(annotator, models, status, log, scan);
  const updater = new Updater(context, log);

  const applyCustomLanguages = (): void => {
    const rejected = setCustomLanguages(getSettings().customLanguages);
    if (rejected.length > 0) {
      log.info(`Ignored ${rejected.length} invalid yoCode.customLanguages entr${rejected.length === 1 ? 'y' : 'ies'}: ${JSON.stringify(rejected)}`);
    }
  };
  applyCustomLanguages();

  context.subscriptions.push(
    log,
    models,
    status,
    triggers,
    updater,
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('yoCode.customLanguages')) {
        applyCustomLanguages();
      }
    }),
    ...registerCommands({ annotator, models, status, log, scan, updater })
  );
  triggers.start();
  updater.start();

  if (!context.globalState.get<boolean>(WELCOME_KEY)) {
    void context.globalState.update(WELCOME_KEY, true);
    void vscode.window
      .showInformationMessage(
        `${EXTENSION_NAME} is on: a description is written at the top of each source file you open. ` +
          'It works offline and uses your chat model (for example Copilot) automatically when available.',
        'Got it',
        'Settings'
      )
      .then((choice) => {
        if (choice === 'Settings') {
          void vscode.commands.executeCommand('workbench.action.openSettings', '@ext:local.file-header-comments');
        }
      });
  }
}

export function deactivate(): void {
  // Everything is disposed through context.subscriptions.
}
