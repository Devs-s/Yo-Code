import * as vscode from 'vscode';
import { getSettings } from '../config';
import { COMMANDS, EXTENSION_NAME } from '../constants';
import { ModelProvider } from '../ai/modelProvider';

export class StatusBar implements vscode.Disposable {
  private readonly item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  private busy = 0;

  constructor(private readonly models: ModelProvider) {
    this.item.command = COMMANDS.showMenu;
    this.refresh();
    this.item.show();
  }

  begin(): void {
    this.busy++;
    this.refresh();
  }

  end(): void {
    this.busy = Math.max(0, this.busy - 1);
    this.refresh();
  }

  refresh(): void {
    const settings = getSettings();
    if (this.busy > 0) {
      this.item.text = `$(sync~spin) ${EXTENSION_NAME}`;
    } else if (!settings.enabled) {
      this.item.text = `$(debug-pause) ${EXTENSION_NAME}`;
    } else {
      this.item.text = `$(comment) ${EXTENSION_NAME}`;
    }
    const tip = new vscode.MarkdownString(undefined, true);
    tip.appendMarkdown(`**${EXTENSION_NAME}**\n\n`);
    tip.appendMarkdown(settings.enabled ? 'Automatic summaries: on\n\n' : 'Automatic summaries: **paused**\n\n');
    tip.appendMarkdown(`${this.models.describe()}\n\n`);
    tip.appendMarkdown('Click for options');
    this.item.tooltip = tip;
  }

  dispose(): void {
    this.item.dispose();
  }
}
