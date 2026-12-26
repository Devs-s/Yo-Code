/**
 * Runs the whole "Hello World in every language" corpus (Tests/not to change)
 * through the pipeline when it is present: nothing may crash, every supported
 * file must round-trip exactly, and every header must be recognised again.
 */
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { decodeBuffer } from '../../core/encoding';
import { describeStatically } from '../../core/description';
import { findHeader } from '../../core/header';
import { applyEdit, buildEdit, buildRemoval, prepare, Prepared } from '../../core/plan';

const root = path.join(__dirname, '..', '..', '..', 'Tests', 'not to change', 'Coding Languages');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

test('corpus: every supported file round-trips exactly', { skip: !fs.existsSync(root) && 'Tests folder not present' }, () => {
  const options = { maxChars: 512 * 1024, excludeLanguages: ['markdown'], upgradeStatic: false };
  let ready = 0;
  const reasons: Record<string, number> = {};
  for (const file of walk(root)) {
    const decoded = decodeBuffer(fs.readFileSync(file));
    if ('skip' in decoded) {
      reasons.binary = (reasons.binary ?? 0) + 1;
      continue;
    }
    const text = decoded.text;
    const p = prepare(text, file, undefined, options);
    if (p.kind === 'skip') {
      reasons[p.reason] = (reasons[p.reason] ?? 0) + 1;
      continue;
    }
    ready++;
    const prepared = p as Prepared;
    const { edit } = buildEdit(prepared, describeStatically(prepared.facts, 'comprehensive'), 'static', 80, 400);
    const out = applyEdit(text, edit);
    assert.ok(findHeader(out, prepared.spec), `${file}: header not recognised after writing`);
    assert.deepEqual(prepare(out, file, undefined, options), { kind: 'skip', reason: 'up-to-date' }, `${file}: not idempotent`);
    const removal = buildRemoval(out, file, undefined);
    assert.ok(removal, `${file}: nothing to remove`);
    assert.equal(out.slice(0, removal.start) + out.slice(removal.end), text, `${file}: removal did not restore the file`);
  }
  console.log(`corpus: ${ready} files supported; skipped:`, JSON.stringify(reasons));
  assert.ok(ready > 300, `only ${ready} corpus files are supported`);
});
