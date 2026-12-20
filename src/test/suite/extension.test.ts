import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

const EXTENSION_ID = 'local.file-header-comments';

suite('yo code extension', () => {
  test('activates and registers its commands', async () => {
    const ext = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(ext, 'extension not found');
    await ext.activate();
    const commands = await vscode.commands.getCommands(true);
    for (const id of [
      'yoCode.annotateCurrentFile',
      'yoCode.annotateWorkspace',
      'yoCode.removeCurrentFile',
      'yoCode.removeWorkspace',
      'yoCode.selectModel',
      'yoCode.toggle',
      'yoCode.showMenu',
      'yoCode.showLog',
    ]) {
      assert.ok(commands.includes(id), `missing command ${id}`);
    }
  });

  test('writes a multi-line description into a file (works offline)', async function () {
    this.timeout(60_000);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yocode-'));
    const file = path.join(dir, 'sample.py');
    fs.writeFileSync(file, 'import os\n\ndef greet(name):\n    return "hi " + name\n');

    const doc = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand('yoCode.annotateCurrentFile');

    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.startsWith('# @file-summary'), text);
    assert.ok(text.split('\n').length > 8, 'expected a multi-line header');
    assert.ok(text.includes('def greet(name):'), 'code must be preserved');

    await vscode.commands.executeCommand('yoCode.removeCurrentFile');
    assert.equal(fs.readFileSync(file, 'utf8'), 'import os\n\ndef greet(name):\n    return "hi " + name\n');
  });
});
