/**
 * @file-summary: The file contains unit tests to verify the registration of commands in a Visual Studio Code extension. [@summary-hash:af79cba1]
 */

import * as assert from 'assert';
import * as vscode from 'vscode';

suite('yo code extension', () => {
	test('registers its commands', async () => {
		const ext = vscode.extensions.getExtension('local.file-header-comments');
		assert.ok(ext, 'extension not found');
		await ext.activate();

		const commands = await vscode.commands.getCommands(true);
		for (const id of [
			'yoCode.annotateWorkspace',
			'yoCode.annotateCurrentFile',
			'yoCode.selectModel',
		]) {
			assert.ok(commands.includes(id), `missing command ${id}`);
		}
	});
});