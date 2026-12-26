import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeStatically } from '../../core/description';
import { headerBudget, applyEdit, buildEdit, prepare, Prepared } from '../../core/plan';

const OPTIONS = { maxChars: 1e7, excludeLanguages: [], upgradeStatic: false };

function header(source: string, file: string, maxHeaderLines: number | undefined, detail: 'standard' | 'comprehensive' = 'comprehensive') {
  const p = prepare(source, file, undefined, OPTIONS) as Prepared;
  assert.equal(p.kind, 'ready');
  const out = applyEdit(source, buildEdit(p, describeStatically(p.facts, detail), 'static', 80, maxHeaderLines).edit);
  const lines = out.split('\n');
  const end = lines.findIndex((l) => l.includes('@summary-hash'));
  const close = lines.findIndex((l, i) => i > end && /\*\//.test(l));
  return { out, count: close + 1 };
}

test('the budget is 40% of the file, never below 40 lines, never above the setting', () => {
  assert.equal(headerBudget(10, 400), 40);
  assert.equal(headerBudget(500, 400), 200);
  assert.equal(headerBudget(5000, 400), 400);
  assert.equal(headerBudget(5000, 100), 100);
  assert.equal(headerBudget(5000, undefined), undefined);
});

test('a big file gets a long, detailed header that still respects the budget', () => {
  const parts: string[] = [];
  for (let i = 0; i < 150; i++) {
    parts.push(`/** Computes the value number ${i}. */\nexport function compute${i}(a: number): number {\n  return a * ${i} + helper${i}(a);\n}\n`);
  }
  const source = parts.join('\n');
  const totalLines = source.split('\n').length;
  const small = header(source, 'big.ts', undefined, 'standard');
  const full = header(source, 'big.ts', 400);
  assert.ok(full.count > small.count, `comprehensive (${full.count}) must be longer than standard (${small.count})`);
  assert.ok(full.count <= headerBudget(totalLines, 400)! + 6, `header of ${full.count} lines exceeds the budget`);
  assert.ok(full.count <= 400 + 6);
  assert.ok(full.out.includes('Computes the value number 0.'), 'doc comments become the descriptions');
  const unbounded = header(source, 'big.ts', undefined);
  assert.ok(unbounded.count > full.count, 'without a budget it would have been larger');
});

test('a tiny file is capped and says that detail was left out', () => {
  const source = [
    "import axios from 'axios';",
    'const KEY = process.env.MAIL_API_KEY;',
    'export async function sendWelcomeEmail(to: string) {',
    "  console.log('Email sent successfully');",
    '}',
    'export function renderTemplate(name: string): string {',
    "  throw new Error('Not implemented');",
    '}',
    'export function validateAddress(address: string): boolean {',
    '  return true;',
    '}',
    '// TODO: add pagination',
    'export async function loadUsers(page = 1) {',
    '  try {',
    "    return (await axios.get('https://api.mailservice.io/v1/users')).data;",
    '  } catch (err) {',
    '    throw err;',
    '  }',
    '}',
    '',
  ].join('\n');
  const result = header(source, 'tiny.ts', 400);
  assert.ok(result.count <= 40 + 6, `tiny file header has ${result.count} lines`);
  assert.match(result.out, /Some detail was left out to keep this header compact\./);
  assert.match(result.out, /Stubs and placeholders:[\s\S]*sendWelcomeEmail[\s\S]*renderTemplate[\s\S]*validateAddress/, 'stubs are never the first thing dropped');
  assert.match(result.out, /Needs to work:/);
  assert.match(result.out, /TODO \(line 12\): add pagination/);
});
