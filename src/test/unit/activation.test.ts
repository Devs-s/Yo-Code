/**
 * Activates the extension against a fake "vscode" module and cross-checks the
 * manifest (package.json) with the code: commands, settings and defaults.
 */
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import Module from 'node:module';
import * as path from 'node:path';
import { test } from 'node:test';

const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as {
  contributes: { commands: Array<{ command: string }>; configuration: { properties: Record<string, { default: unknown }> } };
  activationEvents: string[];
};

const registered = new Map<string, () => unknown>();
const configReads = new Map<string, unknown>();
const disposable = () => ({ dispose() {} });
const noEvent = () => disposable();

class EventEmitter {
  event = noEvent;
  fire() {}
  dispose() {}
}
class MarkdownString {
  appendMarkdown() {
    return this;
  }
}

const fakeVscode = {
  EventEmitter,
  MarkdownString,
  StatusBarAlignment: { Left: 1, Right: 2 },
  ExtensionMode: { Production: 1, Development: 2, Test: 3 },
  Uri: { file: (fsPath: string) => ({ fsPath }), joinPath: (base: { fsPath: string }, ...parts: string[]) => ({ fsPath: [base.fsPath, ...parts].join('/') }), parse: (value: string) => ({ value }) },
  env: { openExternal: () => Promise.resolve(true) },
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  ProgressLocation: { Notification: 15 },
  CancellationTokenSource: class {
    token = { isCancellationRequested: false, onCancellationRequested: noEvent };
    cancel() {}
    dispose() {}
  },
  window: {
    createOutputChannel: () => ({ appendLine() {}, show() {}, dispose() {} }),
    createStatusBarItem: () => ({ show() {}, dispose() {}, text: '', tooltip: undefined, command: undefined }),
    onDidChangeActiveTextEditor: noEvent,
    activeTextEditor: undefined,
    visibleTextEditors: [],
    showInformationMessage: () => Promise.resolve(undefined),
    showWarningMessage: () => Promise.resolve(undefined),
  },
  workspace: {
    onDidSaveTextDocument: noEvent,
    onDidCreateFiles: noEvent,
    onDidChangeConfiguration: noEvent,
    workspaceFolders: undefined,
    getConfiguration: () => ({
      get: (key: string, fallback: unknown) => {
        configReads.set(key, fallback);
        return fallback;
      },
    }),
  },
  commands: {
    registerCommand: (id: string, handler: () => unknown) => {
      registered.set(id, handler);
      return disposable();
    },
    executeCommand: () => Promise.resolve(undefined),
  },
  languages: { match: () => 0 },
  // `lm` is deliberately missing: editors without the chat API must still work.
};

const originalLoad = (Module as unknown as { _load: (...args: unknown[]) => unknown })._load;
(Module as unknown as { _load: (...args: unknown[]) => unknown })._load = function (request: unknown, ...rest: unknown[]) {
  return request === 'vscode' ? fakeVscode : originalLoad.call(this, request, ...rest);
};

const ext = require('../../extension') as typeof import('../../extension');
const { getSettings } = require('../../config') as typeof import('../../config');

function makeContext(mode = 2) {
  const state = new Map<string, unknown>();
  const memento = { get: (k: string, d?: unknown) => (state.has(k) ? state.get(k) : d), update: async (k: string, v: unknown) => void state.set(k, v) };
  return {
    subscriptions: [] as Array<{ dispose(): void }>,
    workspaceState: memento,
    globalState: memento,
    globalStorageUri: { fsPath: '/tmp/yocode-storage' },
    extensionMode: mode,
    extension: { packageJSON: { name: 'file-header-comments', publisher: 'local', version: '0.3.0' } },
  };
}

test('activation registers exactly the commands declared in package.json', () => {
  registered.clear();
  const context = makeContext();
  ext.activate(context as never);
  const declared = manifest.contributes.commands.map((c) => c.command).sort();
  assert.deepEqual([...registered.keys()].sort(), declared);
  assert.ok(manifest.activationEvents.includes('onStartupFinished'));
  context.subscriptions.forEach((s) => s.dispose());
  ext.deactivate();
});

test('every setting the code reads is declared, with the same default', () => {
  configReads.clear();
  getSettings();
  const properties = manifest.contributes.configuration.properties;
  for (const [key, fallback] of configReads) {
    const declared = properties[`yoCode.${key}`];
    assert.ok(declared, `setting yoCode.${key} is read by the code but missing from package.json`);
    assert.deepEqual(declared.default, fallback, `default of yoCode.${key} differs between package.json and the code`);
  }
  for (const name of Object.keys(properties)) {
    assert.ok(configReads.has(name.replace('yoCode.', '')), `${name} is declared in package.json but never read`);
  }
});

test('commands do not throw when no editor or folder is open', async () => {
  registered.clear();
  const context = makeContext();
  ext.activate(context as never);
  for (const id of ['yoCode.annotateCurrentFile', 'yoCode.annotateWorkspace', 'yoCode.removeCurrentFile', 'yoCode.removeWorkspace', 'yoCode.showLog']) {
    await Promise.resolve(registered.get(id)!());
  }
  context.subscriptions.forEach((s) => s.dispose());
});

test('in a production install the updater schedules checks and cleans up its timers', () => {
  registered.clear();
  const context = makeContext(1);
  ext.activate(context as never);
  assert.ok(registered.has('yoCode.checkForUpdates'));
  context.subscriptions.forEach((s) => s.dispose()); // must not leave timers running
  ext.deactivate();
});
