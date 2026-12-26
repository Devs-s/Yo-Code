/**
 * Runs the real Annotator against a tiny fake of the "vscode" module, so the
 * document/edit/save flow is exercised in plain Node (no editor needed).
 */
import * as assert from 'node:assert/strict';
import Module from 'node:module';
import { test } from 'node:test';

interface FakeFile {
  text: string;
  version: number;
  dirty: boolean;
}
const files = new Map<string, FakeFile>();
const saved: string[] = [];

class Position {
  constructor(public line: number, public character: number) {}
}
class Range {
  constructor(public start: Position, public end: Position) {}
}
const offsetOf = (text: string, pos: Position): number => {
  let offset = 0;
  for (let i = 0; i < pos.line; i++) {
    offset = text.indexOf('\n', offset) + 1;
  }
  return offset + pos.character;
};
const positionOf = (text: string, offset: number): Position => {
  const before = text.slice(0, offset);
  const line = before.split('\n').length - 1;
  return new Position(line, offset - (before.lastIndexOf('\n') + 1));
};

class CancellationTokenSource {
  token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) };
  cancel() {
    this.token.isCancellationRequested = true;
  }
  dispose() {}
}

const fakeVscode = {
  Position,
  Range,
  CancellationTokenSource,
  CancellationError: class extends Error {},
  EndOfLine: { LF: 1, CRLF: 2 },
  FileType: { File: 1, Directory: 2 },
  LanguageModelError: class extends Error {},
  LanguageModelChatMessage: { User: (content: string) => ({ content }) },
  WorkspaceEdit: class {
    edits: Array<{ uri: { fsPath: string }; range: Range; text: string }> = [];
    replace(uri: { fsPath: string }, range: Range, text: string) {
      this.edits.push({ uri, range, text });
    }
  },
  languages: { match: () => 0 },
  workspace: {
    getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
    getWorkspaceFolder: () => undefined,
    asRelativePath: (uri: { fsPath: string } | string) => (typeof uri === 'string' ? uri : uri.fsPath),
    fs: {
      stat: async (uri: { fsPath: string }) => ({ type: 1, size: files.get(uri.fsPath)?.text.length ?? 0 }),
    },
    openTextDocument: async (uri: { fsPath: string }) => {
      const file = files.get(uri.fsPath)!;
      return {
        uri,
        languageId: '',
        eol: 1,
        get version() {
          return file.version;
        },
        get isDirty() {
          return file.dirty;
        },
        getText: () => file.text,
        positionAt: (offset: number) => positionOf(file.text, offset),
        save: async () => {
          file.dirty = false;
          saved.push(uri.fsPath);
          return true;
        },
      };
    },
    applyEdit: async (we: { edits: Array<{ uri: { fsPath: string }; range: Range; text: string }> }) => {
      for (const edit of we.edits) {
        const file = files.get(edit.uri.fsPath)!;
        const start = offsetOf(file.text, edit.range.start);
        const end = offsetOf(file.text, edit.range.end);
        file.text = file.text.slice(0, start) + edit.text + file.text.slice(end);
        file.version++;
        file.dirty = true;
      }
      return true;
    },
  },
};

const originalLoad = (Module as unknown as { _load: (...args: unknown[]) => unknown })._load;
(Module as unknown as { _load: (...args: unknown[]) => unknown })._load = function (request: unknown, ...rest: unknown[]) {
  return request === 'vscode' ? fakeVscode : originalLoad.call(this, request, ...rest);
};

const { Annotator } = require('../../services/annotator') as typeof import('../../services/annotator');

const GOOD_ANSWER =
  'SUMMARY: Greets people by name and formats the message for the console output.\nHOW IT WORKS: It concatenates the greeting with the name and returns it.\nKEY PARTS:\n- greet: builds the message\nDEPENDS ON: os\nNOTES: none';

function setup(opts: { ai?: boolean; answer?: string; onRequest?: () => void } = {}) {
  const log = { info: () => undefined, show: () => undefined };
  const status = { begin: () => undefined, end: () => undefined, refresh: () => undefined };
  const memento = { get: (_k: string, d: unknown) => d, update: async () => undefined };
  const model = {
    name: 'fake',
    family: 'fake-mini',
    maxInputTokens: 8000,
    sendRequest: async () => {
      opts.onRequest?.();
      return {
        text: (async function* () {
          yield opts.answer ?? GOOD_ANSWER;
        })(),
      };
    },
  };
  const models = {
    aiOn: opts.ai ?? false,
    canTry() {
      return this.aiOn;
    },
    acquire: async () => model,
    reportSuccess: () => undefined,
    reportFailure: () => undefined,
  };
  const annotator = new Annotator(log as never, models as never, status as never, memento as never);
  const token = new CancellationTokenSource().token;
  return { annotator, models, token };
}

const uri = (path: string) => ({ fsPath: path, scheme: 'file', toString: () => `file://${path}` }) as never;
const SOURCE = 'import os\n\ndef greet(name):\n    return "hi " + name\n';

test('offline: writes a multi-line header, saves, and is idempotent', async () => {
  files.set('/p/a.py', { text: SOURCE, version: 1, dirty: false });
  const { annotator, token } = setup();
  assert.equal(await annotator.annotate(uri('/p/a.py'), token, 'view'), 'updated');
  const text = files.get('/p/a.py')!.text;
  assert.match(text, /^# @file-summary\n# This Python source file defines 1 function, including greet\./);
  assert.match(text, /# Key parts:\n#   - greet\(name\) \(function, line 3\)/);
  assert.match(text, /\(static\)\n\nimport os/);
  assert.equal(files.get('/p/a.py')!.dirty, false, 'file must be saved');
  assert.ok(saved.includes('/p/a.py'));
  assert.ok(annotator.isSelfSave(uri('/p/a.py')));
  assert.equal(await annotator.annotate(uri('/p/a.py'), token, 'view'), 'skipped');
  assert.equal(await annotator.annotate(uri('/p/a.py'), token, 'save'), 'skipped');
});

test('AI: model answer is used; unexpected answers fall back to offline analysis', async () => {
  files.set('/p/b.py', { text: SOURCE, version: 1, dirty: false });
  const ai = setup({ ai: true });
  assert.equal(await ai.annotator.annotate(uri('/p/b.py'), ai.token, 'view'), 'updated');
  assert.match(files.get('/p/b.py')!.text, /Greets people by name/);
  assert.match(files.get('/p/b.py')!.text, /\(ai\)/);

  files.set('/p/c.py', { text: SOURCE, version: 1, dirty: false });
  const bad = setup({ ai: true, answer: 'I cannot help with that.' });
  assert.equal(await bad.annotator.annotate(uri('/p/c.py'), bad.token, 'view'), 'updated');
  assert.match(files.get('/p/c.py')!.text, /\(static\)/);
});

test('an offline header is upgraded once an AI model becomes available', async () => {
  files.set('/p/d.py', { text: SOURCE, version: 1, dirty: false });
  const t = setup();
  await t.annotator.annotate(uri('/p/d.py'), t.token, 'view');
  assert.match(files.get('/p/d.py')!.text, /\(static\)/);
  t.models.aiOn = true;
  assert.equal(await t.annotator.annotate(uri('/p/d.py'), t.token, 'save'), 'updated');
  assert.match(files.get('/p/d.py')!.text, /Greets people by name/);
  assert.equal(await t.annotator.annotate(uri('/p/d.py'), t.token, 'save'), 'skipped');
});

test('unsaved edits and edits made while the model is thinking are never overwritten', async () => {
  files.set('/p/e.py', { text: SOURCE, version: 1, dirty: true });
  const t = setup();
  assert.equal(await t.annotator.annotate(uri('/p/e.py'), t.token, 'view'), 'skipped');
  assert.equal(files.get('/p/e.py')!.text, SOURCE);

  files.set('/p/f.py', { text: SOURCE, version: 1, dirty: false });
  const typing = setup({
    ai: true,
    onRequest: () => {
      const f = files.get('/p/f.py')!;
      f.text += 'x = 1\n';
      f.version++;
      f.dirty = true;
    },
  });
  assert.equal(await typing.annotator.annotate(uri('/p/f.py'), typing.token, 'view'), 'skipped');
  assert.equal(files.get('/p/f.py')!.text, SOURCE + 'x = 1\n', 'user text must be untouched');
});

test('unsupported and excluded files are ignored; remove restores the original', async () => {
  files.set('/p/data.json', { text: '{"a":1}\n', version: 1, dirty: false });
  files.set('/p/node_modules/x/a.js', { text: 'var a = 1;\n', version: 1, dirty: false });
  const t = setup();
  assert.equal(await t.annotator.annotate(uri('/p/data.json'), t.token, 'view'), 'skipped');
  assert.equal(await t.annotator.annotate(uri('/p/node_modules/x/a.js'), t.token, 'view'), 'skipped');

  files.set('/p/g.py', { text: SOURCE, version: 1, dirty: false });
  await t.annotator.annotate(uri('/p/g.py'), t.token, 'view');
  assert.equal(await t.annotator.remove(uri('/p/g.py')), 'removed');
  assert.equal(files.get('/p/g.py')!.text, SOURCE);
  assert.equal(await t.annotator.remove(uri('/p/g.py')), 'none');
});
