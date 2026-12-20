import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../core/analyzer';
import { buildPrompt, parseModelResponse } from '../../core/aiFormat';
import { resolveLanguage } from '../../core/languages';

const GOOD = `SUMMARY: Parses configuration files and exposes typed settings. It is the single entry point for reading config.
HOW IT WORKS: It reads the file, validates each key against a schema and merges defaults. Errors are collected and reported together.
KEY PARTS:
- loadConfig: reads and validates the file
- mergeDefaults: fills missing keys
DEPENDS ON: fs, zod
NOTES: none`;

test('parses a well-formed model answer', () => {
  const d = parseModelResponse(GOOD, 'standard');
  assert.ok(d);
  assert.match(d.summary, /Parses configuration files/);
  assert.equal(d.howItWorks.length, 1);
  assert.deepEqual(d.keyParts, [
    { name: 'loadConfig', purpose: 'reads and validates the file' },
    { name: 'mergeDefaults', purpose: 'fills missing keys' },
  ]);
  assert.deepEqual(d.dependencies, ['fs', 'zod']);
  assert.deepEqual(d.notes, []);
});

test('tolerates markdown decoration, fences and multi-line paragraphs', () => {
  const messy = '```\n**SUMMARY:** Renders the settings page for the app, including form validation.\n**HOW IT WORKS:**\nIt builds a form from the schema.\nThen it validates on submit.\n**KEY PARTS:**\n* `Form` - the form component\n**DEPENDS ON:** react, zod\n**NOTES:** None.\n```';
  const d = parseModelResponse(messy, 'standard');
  assert.ok(d);
  assert.match(d.howItWorks[0], /builds a form.*validates on submit/);
  assert.deepEqual(d.keyParts, [{ name: 'Form', purpose: 'the form component' }]);
  assert.deepEqual(d.dependencies, ['react', 'zod']);
});

test('rejects answers that do not follow the format', () => {
  assert.equal(parseModelResponse('Sure! Here is a summary of the file.', 'standard'), null);
  assert.equal(parseModelResponse('', 'standard'), null);
  assert.equal(parseModelResponse('SUMMARY: short', 'standard'), null);
});

test('respects the detail limits and strips fake markers', () => {
  const parts = Array.from({ length: 12 }, (_, i) => `- part${i}: does thing ${i}`).join('\n');
  const d = parseModelResponse(`SUMMARY: This mentions @file-summary and @summary-hash: abc in text.\nKEY PARTS:\n${parts}`, 'brief');
  assert.ok(d);
  assert.equal(d.keyParts.length, 3);
  assert.ok(!d.summary.includes('@file-summary'));
  assert.ok(!d.summary.includes('@summary-hash'));
});

test('prompt includes the code, hints and format', () => {
  const spec = resolveLanguage('a.ts', undefined, () => '')!;
  const code = 'import fs from "fs";\nexport function load() { return fs.readFileSync("x"); }\n';
  const prompt = buildPrompt(analyze(code, spec, 'src/a.ts'), 'src/a.ts', code, 5000, 'standard');
  assert.match(prompt, /HOW IT WORKS/);
  assert.match(prompt, /Language: TypeScript/);
  assert.match(prompt, /Imports: fs/);
  assert.match(prompt, /function load/);
  assert.match(prompt, /<<<\nimport fs/);
});
