import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { describeStatically, emptyDescription } from '../../core/description';
import { computeHash, findHeader, stripHeader } from '../../core/header';
import { languageDefinitions, resolveLanguage } from '../../core/languages';
import { applyEdit, buildEdit, buildRemoval, prepare, PrepareOptions, Prepared } from '../../core/plan';

const OPTIONS: PrepareOptions = { maxChars: 600000, excludeLanguages: [], upgradeStatic: false };

function annotate(text: string, file: string, opts: Partial<PrepareOptions> = {}, id?: string): { out: string; p: Prepared } {
  const p = prepare(text, file, id, { ...OPTIONS, ...opts });
  assert.equal(p.kind, 'ready', `expected ${file} to be ready, got ${JSON.stringify(p)}`);
  const ready = p as Prepared;
  const { edit } = buildEdit(ready, describeStatically(ready.facts, 'standard'), 'static', 80);
  return { out: applyEdit(text, edit), p: ready };
}

function sampleFor(def: { name: string }): string {
  if (def.name === 'PHP') {
    return '<?php\n$x = 1;\nfunction hello() { return $x; }\n';
  }
  return 'x = 1\nfunction hello()\n  return x\nend\n';
}

test('every language: insert, detect, stay up to date, and remove cleanly', () => {
  for (const def of languageDefinitions()) {
    const byIdOnly = def.exts.length === 0 && def.files.length === 0;
    const file = def.exts.length ? `sample${def.exts[0]}` : (def.files[0] ?? 'sample.txt');
    const id = byIdOnly ? def.ids[0] : undefined;
    const text = sampleFor(def);
    const { out, p } = annotate(text, file, {}, id);

    const header = findHeader(out, p.spec);
    assert.ok(header, `${def.name}: header not found after insert\n${out}`);
    assert.equal(header.hash, computeHash(stripHeader(out, header)), `${def.name}: hash mismatch`);
    assert.equal(header.source, 'static');

    const again = prepare(out, file, id, OPTIONS);
    assert.deepEqual(again, { kind: 'skip', reason: 'up-to-date' }, `${def.name}: not idempotent`);

    const removal = buildRemoval(out, file, id);
    assert.ok(removal, `${def.name}: nothing to remove`);
    const restored = out.slice(0, removal.start) + out.slice(removal.end);
    assert.equal(restored, text, `${def.name}: removal did not restore the original`);

    const inserted = out.slice(header.start, header.end).split('\n');
    assert.ok(inserted.length >= 5, `${def.name}: header should be multi-line`);
    assert.ok(Math.max(...inserted.map((l) => l.length)) <= 100, `${def.name}: line too long`);
  }
});

test('shebang, XML prolog and encoding cookie stay on top', () => {
  const sh = annotate('#!/bin/sh\necho hi\n', 'a.sh').out;
  assert.ok(sh.startsWith('#!/bin/sh\n# @file-summary'), sh);

  const xml = annotate('<?xml version="1.0"?>\n<a><b/></a>\n', 'a.xml').out;
  assert.ok(xml.startsWith('<?xml version="1.0"?>\n<!--\n  @file-summary'), xml);

  const py = annotate('#!/usr/bin/env python\n# -*- coding: utf-8 -*-\nprint(1)\n', 'a.py').out;
  assert.ok(py.startsWith('#!/usr/bin/env python\n# -*- coding: utf-8 -*-\n# @file-summary'), py);

  const rustAttr = annotate('#![allow(dead_code)]\nfn main() {}\n', 'a.rs').out;
  assert.ok(rustAttr.startsWith('// @file-summary'), 'inner attribute is not a shebang');
});

test('special first lines are preserved', () => {
  assert.ok(annotate('@charset "UTF-8";\na { color: red; }\n', 'a.css').out.startsWith('@charset "UTF-8";\n/*'));
  assert.ok(annotate('// swift-tools-version:5.9\nlet x = 1\n', 'Package.swift').out.startsWith('// swift-tools-version:5.9\n//'));
  assert.ok(annotate('#lang racket\n(define x 1)\n', 'a.rkt').out.startsWith('#lang racket\n;;'));
  assert.ok(annotate('# syntax=docker/dockerfile:1\nFROM node:20\n', 'Dockerfile').out.startsWith('# syntax=docker/dockerfile:1\n# @file-summary'));
  assert.ok(annotate('<!DOCTYPE html>\n<html></html>\n', 'a.html').out.startsWith('<!DOCTYPE html>\n<!--'));
  assert.ok(annotate('<?php\necho 1;\n', 'a.php').out.startsWith('<?php\n/*'));
  assert.ok(annotate('---\ntitle: x\n---\n# Hi\n', 'a.md', {}).out.startsWith('---\ntitle: x\n---\n<!--'));
});

test('batch files keep "@echo off" first so the header is not echoed; percent signs survive in words', () => {
  const bat = annotate('@echo off\necho hi\n', 'a.bat').out;
  assert.ok(bat.startsWith('@echo off\nREM @file-summary'), bat);
  assert.match(bat, /0 percent comments/);
  assert.ok(!/REM .*%/.test(bat));
});

test('a Dockerfile parser directive is not mistaken for the file description', () => {
  const out = annotate('# syntax=docker/dockerfile:1\nFROM node:20\nCMD ["node"]\n', 'Dockerfile').out;
  assert.ok(!/@file-summary\n# syntax=/.test(out));
  assert.match(out, /# @file-summary\n# This Dockerfile container build file/);
});

test('files that cannot take a header are skipped', () => {
  assert.deepEqual(prepare('<div>hi</div>\n<?php echo 1; ?>\n', 'a.php', undefined, OPTIONS), { kind: 'skip', reason: 'no-insertion-point' });
  assert.deepEqual(prepare('---\nimport x from "y";\n---\n<div/>\n', 'a.astro', undefined, OPTIONS), { kind: 'skip', reason: 'no-insertion-point' });
  assert.deepEqual(prepare('{"a": 1}\n', 'a.json', undefined, OPTIONS), { kind: 'skip', reason: 'unsupported' });
  assert.deepEqual(prepare('x = 1\n', 'node_modules/p/a.py', undefined, OPTIONS), { kind: 'skip', reason: 'excluded' });
  assert.deepEqual(prepare('// Code generated by protoc. DO NOT EDIT.\npackage x\n', 'a.go', undefined, OPTIONS), { kind: 'skip', reason: 'generated' });
  assert.deepEqual(prepare('x = 1\n', 'a.py', 'python', { ...OPTIONS, excludeLanguages: ['python'] }), { kind: 'skip', reason: 'excluded-language' });
  assert.deepEqual(prepare('   \n', 'a.py', undefined, OPTIONS), { kind: 'skip', reason: 'empty' });
  assert.deepEqual(prepare('x'.repeat(5000) + '\n', 'a.js', undefined, OPTIONS), { kind: 'skip', reason: 'minified' });
});

test('licence comments stay first, the header goes right after', () => {
  const text = '/* Copyright (c) 2020 Someone.\n * Licensed under MIT.\n */\n\nint main(void) { return 0; }\n';
  const { out, p } = annotate(text, 'a.c');
  assert.ok(out.startsWith('/* Copyright'), out);
  const header = findHeader(out, p.spec);
  assert.ok(header);
  const removal = buildRemoval(out, 'a.c', undefined);
  assert.ok(removal);
  assert.equal(out.slice(0, removal.start) + out.slice(removal.end), text);
  assert.deepEqual(prepare(out, 'a.c', undefined, OPTIONS), { kind: 'skip', reason: 'up-to-date' });

  const hashLic = '# SPDX-License-Identifier: MIT\n# Copyright 2024\n\nimport os\n';
  assert.ok(annotate(hashLic, 'a.py').out.startsWith('# SPDX-License-Identifier'));
});

test('editing the code makes the header stale; editing the header does not', () => {
  const { out, p } = annotate('def f():\n    return 1\n', 'a.py');
  const changed = out.replace('return 1', 'return 2');
  const stale = prepare(changed, 'a.py', undefined, OPTIONS);
  assert.equal(stale.kind, 'ready');
  assert.ok((stale as Prepared).header);
  const header = findHeader(out, p.spec);
  assert.ok(header);
  const reworded = out.replace(/\n# How it works:/, '\n# How it works (edited):');
  assert.deepEqual(prepare(reworded, 'a.py', undefined, OPTIONS), { kind: 'skip', reason: 'up-to-date' });
});

test('replacing an existing header keeps exactly one', () => {
  const first = annotate('def f():\n    return 1\n', 'a.py');
  const changed = first.out.replace('return 1', 'return 2\n\ndef g():\n    return 3');
  const second = annotate(changed, 'a.py');
  assert.equal(second.out.split('@file-summary').length - 1, 1);
  assert.ok(second.out.includes('def g():'));
});

test('static headers are upgraded when AI becomes available', () => {
  const { out } = annotate('def f():\n    return 1\n', 'a.py');
  assert.deepEqual(prepare(out, 'a.py', undefined, OPTIONS), { kind: 'skip', reason: 'up-to-date' });
  assert.equal(prepare(out, 'a.py', undefined, { ...OPTIONS, upgradeStatic: true }).kind, 'ready');
});

test('CRLF files and byte-order marks survive', () => {
  const crlf = annotate('def f():\r\n    return 1\r\n', 'a.py').out;
  assert.ok(!/[^\r]\n/.test(crlf), 'mixed line endings');
  const bom = annotate('\uFEFFdef f():\n    return 1\n', 'a.py').out;
  assert.ok(bom.startsWith('\uFEFF# @file-summary'), JSON.stringify(bom.slice(0, 30)));
  assert.equal(bom.split('\uFEFF').length, 2);
  const original = '\uFEFFdef f():\n    return 1\n';
  const removal = buildRemoval(bom, 'a.py', undefined);
  assert.ok(removal);
  assert.equal(bom.slice(0, removal.start) + bom.slice(removal.end), original, 'removal must keep the BOM');
});

test('file without trailing newline and header-only edge cases', () => {
  const { out } = annotate('x = 1', 'a.py');
  assert.ok(out.endsWith('x = 1'));
  assert.deepEqual(prepare(out, 'a.py', undefined, OPTIONS), { kind: 'skip', reason: 'up-to-date' });
});

test('a header-sized comment with only a marker (no hash) is not treated as ours', () => {
  const text = '# @file-summary: written by hand\nx = 1\n';
  const p = prepare(text, 'a.py', undefined, OPTIONS) as Prepared;
  assert.equal(p.kind, 'ready');
  assert.equal(p.header, null);
});

test('upgrades the old single-line header format', () => {
  const old = '/**\n * @file-summary: Does things. [@summary-hash:deadbeef]\n */\n\nconst a = 1;\n';
  const p = prepare(old, 'a.ts', undefined, OPTIONS) as Prepared;
  assert.equal(p.kind, 'ready');
  assert.ok(p.header);
  const { edit } = buildEdit(p, describeStatically(p.facts, 'standard'), 'static', 80);
  const out = applyEdit(old, edit);
  assert.equal(out.split('@file-summary').length - 1, 1);
  assert.ok(out.includes('const a = 1;'));
  const oneLine = '// @file-summary: Does things. [@summary-hash:deadbeef]\nfn a() {}\n';
  const q = prepare(oneLine, 'a.rs', undefined, OPTIONS) as Prepared;
  assert.ok(q.header);
});

test('hostile description text cannot break out of the comment', () => {
  const p = prepare('int x;\n', 'a.c', undefined, OPTIONS) as Prepared;
  const desc = { ...emptyDescription('Closes */ early and opens /* again \\'), howItWorks: ['ends with backslash \\'] };
  const out = applyEdit(p.text, buildEdit(p, desc, 'ai', 80).edit);
  const header = findHeader(out, p.spec);
  assert.ok(header);
  assert.ok(out.endsWith('int x;\n'));
  assert.equal(out.split('*/').length - 1, 1, 'only the real closer may remain');
  const html = prepare('<p>x</p>\n', 'a.html', undefined, OPTIONS) as Prepared;
  const htmlOut = applyEdit(html.text, buildEdit(html, { ...desc, summary: 'a --> b --- c' }, 'ai', 80).edit);
  assert.equal(htmlOut.split('-->').length - 1, 1);
  const bat = prepare('@echo off\necho hi\n', 'a.bat', undefined, OPTIONS) as Prepared;
  const batOut = applyEdit(bat.text, buildEdit(bat, { ...desc, summary: '100% safe & sound | ^ > <' }, 'ai', 80).edit);
  assert.ok(!/REM .*[%&|^<>]/.test(batOut));
});

test('the extension never mistakes its own source code for a header', () => {
  const root = path.join(__dirname, '..', '..', '..', 'src');
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  const files = walk(root).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length > 5);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const spec = resolveLanguage(file, undefined, () => text);
    assert.ok(spec);
    assert.equal(findHeader(text, spec), null, `${file} was mistaken for already annotated`);
  }
});
