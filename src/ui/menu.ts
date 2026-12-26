import * as vscode from 'vscode';
import { getSettings } from '../config';
import { COMMANDS, EXTENSION_NAME } from '../constants';

interface Item extends vscode.QuickPickItem {
  run: () => Thenable<unknown>;
}

const exec = (command: string) => () => vscode.commands.executeCommand(command);

/** The menu behind the status bar item. */
export async function showMenu(): Promise<void> {
  const enabled = getSettings().enabled;
  const items: Item[] = [
    { label: '$(file-code) Update this file', description: 'Write or refresh the description now', run: exec(COMMANDS.annotateCurrentFile) },
    { label: '$(files) Sync whole workspace', description: 'Describe every supported file', run: exec(COMMANDS.annotateWorkspace) },
    {
      label: enabled ? '$(debug-pause) Pause automatic summaries' : '$(play) Resume automatic summaries',
      run: exec(COMMANDS.toggle),
    },
    { label: '$(sparkle) Choose AI model', run: exec(COMMANDS.selectModel) },
    { label: '$(cloud-download) Check for updates', run: exec(COMMANDS.checkForUpdates) },
    { label: '$(trash) Remove description from this file', run: exec(COMMANDS.removeCurrentFile) },
    { label: '$(trash) Remove all descriptions and pause', run: exec(COMMANDS.removeWorkspace) },
    { label: '$(output) Show log', run: exec(COMMANDS.showLog) },
    { label: '$(gear) Settings', run: () => vscode.commands.executeCommand('workbench.action.openSettings', '@ext:local.file-header-comments') },
  ];
  const picked = await vscode.window.showQuickPick(items, { placeHolder: EXTENSION_NAME });
  await picked?.run();
}
