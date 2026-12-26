import * as vscode from 'vscode';
import { ModelProvider } from '../ai/modelProvider';
import { getSettings, updateSetting } from '../config';
import { COMMANDS, EXTENSION_NAME } from '../constants';
import { Annotator, Outcome } from '../services/annotator';
import { scanFolders, ScanDeps } from '../services/bulkScan';
import { Updater } from '../services/updater';
import { Logger } from '../ui/logger';
import { showMenu } from '../ui/menu';
import { StatusBar } from '../ui/statusBar';

interface Deps {
  annotator: Annotator;
  models: ModelProvider;
  status: StatusBar;
  log: Logger;
  scan: ScanDeps;
  updater: Updater;
}

const MESSAGES: Record<Outcome, string> = {
  updated: 'Description written.',
  skipped: 'Nothing to do: the file is unsupported, excluded, too large, or has unsaved changes.',
  failed: 'Could not write the description. See the log for details.',
  cancelled: 'Cancelled.',
};

function activeFileUri(): vscode.Uri | undefined {
  const uri = vscode.window.activeTextEditor?.document.uri;
  if (!uri) {
    void vscode.window.showInformationMessage('Open a file first.');
    return undefined;
  }
  if (uri.scheme !== 'file') {
    void vscode.window.showInformationMessage(`${EXTENSION_NAME} only works on files saved on disk.`);
    return undefined;
  }
  return uri;
}

async function chooseModel(models: ModelProvider): Promise<void> {
  if (!models.supported) {
    void vscode.window.showInformationMessage('This editor has no chat model API, so offline analysis is used.');
    return;
  }
  const available = await vscode.lm.selectChatModels();
  if (available.length === 0) {
    void vscode.window.showInformationMessage(
      'No AI model is available right now (install GitHub Copilot and sign in for richer descriptions). Offline analysis is used meanwhile.'
    );
    return;
  }
  interface Item extends vscode.QuickPickItem {
    family: string;
  }
  const items: Item[] = [
    { label: 'Automatic', description: 'Pick a fast model for me', family: '' },
    ...available.map((m) => ({ label: m.name, description: m.family, detail: m.vendor, family: m.family })),
  ];
  const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Model used to write descriptions' });
  if (picked) {
    await updateSetting('modelFamily', picked.family, vscode.ConfigurationTarget.Global);
    models.reset();
  }
}

export function registerCommands(deps: Deps): vscode.Disposable[] {
  const { annotator, models, status, log, scan, updater } = deps;
  return [
    vscode.commands.registerCommand(COMMANDS.annotateCurrentFile, async () => {
      const uri = activeFileUri();
      if (!uri) {
        return;
      }
      const doc = vscode.window.activeTextEditor?.document;
      if (doc?.isDirty) {
        await doc.save();
      }
      await annotator.setOptOut(uri, false);
      const outcome = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `${EXTENSION_NAME}: writing description`, cancellable: true },
        (_progress, token) => annotator.annotate(uri, token, 'command')
      );
      void vscode.window.showInformationMessage(MESSAGES[outcome]);
    }),

    vscode.commands.registerCommand(COMMANDS.annotateWorkspace, () =>
      scanFolders(scan, (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri), 'annotate', true)
    ),

    vscode.commands.registerCommand(COMMANDS.annotateFolder, async (target?: vscode.Uri) => {
      let folder = target;
      if (!folder) {
        const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Describe this folder' });
        folder = picked?.[0];
      }
      if (folder) {
        await scanFolders(scan, [folder], 'annotate', true);
      }
    }),

    vscode.commands.registerCommand(COMMANDS.checkForUpdates, () => updater.check(true)),

    vscode.commands.registerCommand(COMMANDS.removeCurrentFile, async () => {
      const uri = activeFileUri();
      if (!uri) {
        return;
      }
      const result = await annotator.remove(uri);
      if (result === 'removed') {
        await annotator.setOptOut(uri, true);
      }
      void vscode.window.showInformationMessage(
        result === 'removed'
          ? 'Description removed. This file will be left alone until you update it manually.'
          : result === 'none'
            ? 'This file has no description from this extension.'
            : 'Could not remove the description.'
      );
    }),

    vscode.commands.registerCommand(COMMANDS.removeWorkspace, async () => {
      await scanFolders(scan, (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri), 'remove', true);
      status.refresh();
    }),
    vscode.commands.registerCommand(COMMANDS.selectModel, () => chooseModel(models)),

    vscode.commands.registerCommand(COMMANDS.toggle, async () => {
      const enabled = !getSettings().enabled;
      await updateSetting('enabled', enabled, vscode.ConfigurationTarget.Global);
      status.refresh();
      void vscode.window.showInformationMessage(`${EXTENSION_NAME}: automatic summaries ${enabled ? 'resumed' : 'paused'}.`);
    }),

    vscode.commands.registerCommand(COMMANDS.showMenu, () => showMenu()),
    vscode.commands.registerCommand(COMMANDS.showLog, () => log.show()),
  ];
}
