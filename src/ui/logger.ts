import * as vscode from 'vscode';
import { EXTENSION_NAME } from '../constants';

export class Logger implements vscode.Disposable {
  private readonly channel = vscode.window.createOutputChannel(EXTENSION_NAME);

  info(message: string): void {
    this.channel.appendLine(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
  }

  show(): void {
    this.channel.show(true);
  }

  dispose(): void {
    this.channel.dispose();
  }
}
