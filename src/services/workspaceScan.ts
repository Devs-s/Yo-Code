import * as vscode from 'vscode';
import { ModelProvider } from '../ai/modelProvider';
import { getSettings, updateSetting } from '../config';
import { EXTENSION_NAME, MAX_CONSECUTIVE_FAILURES } from '../constants';
import { EXCLUDE_GLOB, isExcludedPath } from '../core/exclusions';
import { hasKnownName } from '../core/languages';
import { Logger } from '../ui/logger';
import { Annotator } from './annotator';

async function listCandidates(): Promise<vscode.Uri[]> {
  const found = await vscode.workspace.findFiles('**/*', EXCLUDE_GLOB, 20000);
  return found.filter((uri) => hasKnownName(uri.fsPath) && !isExcludedPath(uri.fsPath));
}

/** Adds or refreshes headers in every supported file of the workspace. */
export async function syncWorkspace(
  annotator: Annotator,
  models: ModelProvider,
  log: Logger,
  interactive: boolean
): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) {
    if (interactive) {
      void vscode.window.showInformationMessage('Open a folder first.');
    }
    return;
  }
  const files = await listCandidates();
  if (files.length === 0) {
    if (interactive) {
      void vscode.window.showInformationMessage('No supported source files found in this workspace.');
    }
    return;
  }

  if (interactive) {
    const choice = await vscode.window.showWarningMessage(
      `${EXTENSION_NAME} will check ${files.length} file(s) and add or refresh a description comment at the top of each. ` +
        'Files that are already up to date are not touched. Continue?',
      { modal: true },
      'Continue'
    );
    if (choice !== 'Continue') {
      return;
    }
  }

  const model = models.canTry() ? await models.acquire() : undefined;
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `${EXTENSION_NAME}: summarizing files`, cancellable: true },
    async (progress, token) => {
      let updated = 0;
      let failures = 0;
      for (let i = 0; i < files.length; i++) {
        if (token.isCancellationRequested) {
          break;
        }
        progress.report({ message: `${i + 1}/${files.length} ${vscode.workspace.asRelativePath(files[i])}`, increment: 100 / files.length });
        const outcome = await annotator.annotate(files[i], token, 'scan', model);
        if (outcome === 'updated') {
          updated++;
          failures = 0;
        } else if (outcome === 'failed' && ++failures >= MAX_CONSECUTIVE_FAILURES) {
          void vscode.window.showWarningMessage(`${EXTENSION_NAME} stopped after repeated errors. See the log for details.`);
          break;
        } else if (outcome !== 'failed') {
          failures = 0;
        }
      }
      log.info(`Workspace sync finished: ${updated} file(s) updated.`);
      if (interactive || updated > 0) {
        void vscode.window.showInformationMessage(`${EXTENSION_NAME}: ${updated} file(s) updated.`);
      }
    }
  );
}

/** Removes every header and pauses automatic summaries for the workspace. */
export async function removeAllHeaders(annotator: Annotator, log: Logger): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) {
    void vscode.window.showInformationMessage('Open a folder first.');
    return;
  }
  const files = await listCandidates();
  const choice = await vscode.window.showWarningMessage(
    `Remove every ${EXTENSION_NAME} description from ${files.length} candidate file(s) and pause automatic summaries?`,
    { modal: true },
    'Remove and pause'
  );
  if (choice !== 'Remove and pause') {
    return;
  }
  // Pause first so our own saves are not summarized again.
  await updateSetting('enabled', false, vscode.ConfigurationTarget.Workspace);
  let removed = 0;
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `${EXTENSION_NAME}: removing summaries`, cancellable: true },
    async (progress, token) => {
      for (let i = 0; i < files.length && !token.isCancellationRequested; i++) {
        progress.report({ message: `${i + 1}/${files.length}`, increment: 100 / files.length });
        if ((await annotator.remove(files[i])) === 'removed') {
          removed++;
        }
      }
    }
  );
  log.info(`Removed ${removed} summaries and paused automatic updates.`);
  void vscode.window.showInformationMessage(
    `${EXTENSION_NAME}: removed ${removed} description(s) and paused. Run "${EXTENSION_NAME}: Pause / Resume" to turn it back on.`
  );
}
