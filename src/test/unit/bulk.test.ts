import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { BulkOptions, formatReport, runBulk } from '../../core/bulk';
import { decodeBuffer, encodeText } from '../../core/encoding';
import { isIgnored, makeGlobMatcher, parseGitignore } from '../../core/gitignore';
import { ScanCache } from '../../core/scanCache';

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'yocode-bulk-'));
}
function put(root: string, rel: string, content: string | Buffer): string {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return abs;
}
const options = (roots: string[], extra: Partial<BulkOptions> = {}): BulkOptions => ({
  roots,
  mode: 'annotate',
  prepare: { maxChars: 512 * 1024, excludeLanguages: ['markdown'], skipGenerated: true },
  detail: 'comprehensive',
  wrapColumn: 80,
  maxHeaderLines: 400,
  respectGitignore: true,
  concurrency: 4,
  ...extra,
});

test('gitignore rules behave like git', () => {
  const rules = parseGitignore('# comment\n*.log\nbuild/\n/root-only.txt\n!keep.log\ndocs/**/*.tmp\n**/cache\nfoo/bar\n');
  const ig = (p: string, dir = false) => isIgnored(rules, p, dir);
  assert.ok(ig('a.log') && ig('x/y/a.log'));
  assert.ok(!ig('keep.log'), 'negation');
  assert.ok(ig('build', true) && ig('src/build', true));
  assert.ok(!ig('build', false), 'dir-only pattern does not match a file');
  assert.ok(ig('root-only.txt') && !ig('sub/root-only.txt'));
  assert.ok(ig('docs/a/b/c.tmp') && !ig('other/a.tmp'));
  assert.ok(ig('x/cache', true) && ig('cache', true));
  assert.ok(ig('foo/bar') && !ig('x/foo/bar'), 'a slash in the middle anchors the pattern');
  const nested = parseGitignore('*.gen.c\n', 'src/');
  assert.ok(isIgnored(nested, 'src/a.gen.c', false) && !isIgnored(nested, 'other/a.gen.c', false));
  const globs = makeGlobMatcher(['**/ThirdParty/**', '*.generated.cpp']);
  assert.ok(globs('Engine/ThirdParty/zlib/zlib.c', false) && globs('a/b/x.generated.cpp', false) && !globs('Engine/Core/a.cpp', false));
});

test('encodings round-trip byte for byte', () => {
  const latin = Buffer.from([0x2f, 0x2f, 0x20, 0x63, 0x61, 0x66, 0xe9, 0x0a, 0x69, 0x6e, 0x74, 0x3b, 0x0a]); // "// café\nint;\n" in Windows-1252
  const d1 = decodeBuffer(latin);
  assert.ok('text' in d1 && d1.encoding === 'latin1');
  assert.deepEqual(encodeText((d1 as { text: string }).text, 'latin1'), latin);
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('int x;\n', 'utf16le')]);
  const d2 = decodeBuffer(utf16);
  assert.ok('text' in d2 && d2.encoding === 'utf16le');
  assert.deepEqual(encodeText((d2 as { text: string }).text, 'utf16le'), utf16);
  const be = Buffer.from(utf16).swap16();
  const d3 = decodeBuffer(be);
  assert.ok('text' in d3 && d3.encoding === 'utf16be' && d3.text === (d2 as { text: string }).text);
  assert.deepEqual(encodeText((d3 as { text: string }).text, 'utf16be'), be);
  assert.deepEqual(decodeBuffer(Buffer.from([1, 2, 0, 3])), { skip: 'binary' });
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('é\n')]);
  const d4 = decodeBuffer(bom);
  assert.ok('text' in d4 && d4.encoding === 'utf8' && d4.text.startsWith('\uFEFF'));
  assert.deepEqual(encodeText((d4 as { text: string }).text, 'utf8'), bom);
});

test('a project that lives under a folder named "build" is scanned (C, C++ and C# included)', async () => {
  const base = tmp();
  const root = path.join(base, 'build', 'bin', 'MyGame'); // every ancestor is a "junk" name
  put(root, 'Engine/Source/Core/Math.cpp', '#include <cmath>\nfloat Sq(float x) { return x * x; }\n');
  put(root, 'Engine/Source/Core/Math.h', '#pragma once\nfloat Sq(float x);\n');
  put(root, 'Game/Player.cs', 'using System;\nclass Player { public void Run() { Console.WriteLine("hi"); } }\n');
  put(root, 'Game/Main.c', '#include <stdio.h>\nint main(void) { printf("x"); return 0; }\n');
  put(root, 'Engine/Source/Core/Util.cc', 'int util() { return 1; }\n');
  put(root, 'Engine/Source/Core/Util.hpp', 'int util();\n');
  const stats = await runBulk(options([root]));
  assert.equal(stats.updated, 6, JSON.stringify(stats.skipped));
  for (const rel of ['Engine/Source/Core/Math.cpp', 'Game/Player.cs', 'Game/Main.c']) {
    const text = fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
    assert.ok(text.includes('@file-summary'), rel);
  }
  fs.rmSync(base, { recursive: true, force: true });
});

test('real-world mix: gitignore, junk folders, encodings, generated, minified, unsupported types', async () => {
  const root = tmp();
  put(root, '.gitignore', 'gen/\n*.log\n');
  put(root, 'src/a.c', 'int a(void) { return 1; }\n');
  put(root, 'src/ignored.log', 'x');
  put(root, 'gen/b.c', 'int b(void) { return 2; }\n');
  put(root, 'node_modules/pkg/index.js', 'module.exports = 1;\n');
  put(root, 'bin/Debug/x.cs', 'class X {}\n');
  put(root, 'src/gen_out.cs', '// <auto-generated>\nclass G {}\n');
  put(root, 'src/min.js', `var a=1;${'x'.repeat(5000)}\n`.repeat(3));
  put(root, 'assets/pic.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]));
  put(root, 'src/data.xyz', 'whatever');
  put(root, 'src/empty.c', '');
  const latinBytes = Buffer.from('// caf\u00e9 notes\nint f(void) { return 3; }\n', 'latin1');
  put(root, 'src/legacy.c', latinBytes);
  const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('class U { void Go() { } }\r\n', 'utf16le')]);
  put(root, 'src/Utf16.cs', u16);
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('using System;\r\nclass B { }\r\n')]);
  put(root, 'src/Bom.cs', bom);
  put(root, 'tools/run', '#!/usr/bin/env python3\nprint("hi")\n');
  put(root, 'LICENSE', 'MIT License text\n');

  const stats = await runBulk(options([root]));

  const read = (rel: string) => fs.readFileSync(path.join(root, ...rel.split('/')));
  assert.ok(read('src/a.c').toString().includes('@file-summary'));
  assert.ok(!read('gen/b.c').toString().includes('@file-summary'), 'gitignored folder untouched');
  assert.ok(!read('node_modules/pkg/index.js').toString().includes('@file-summary'));
  assert.ok(!read('bin/Debug/x.cs').toString().includes('@file-summary'));
  assert.ok(!read('src/gen_out.cs').toString().includes('@file-summary'), 'generated');
  assert.equal(stats.skipped['generated'], 1);
  assert.equal(stats.skipped['minified'], 1);
  assert.equal(stats.skipped['empty'], 1);
  assert.equal(stats.unsupportedExt['.xyz'], 1);
  assert.ok(read('tools/run').toString().includes('# @file-summary'), 'extension-less script found by its shebang');
  assert.ok(!read('LICENSE').toString().includes('@file-summary'));

  const legacy = read('src/legacy.c');
  assert.ok(legacy.includes(Buffer.from('// caf\u00e9 notes', 'latin1')), 'legacy bytes preserved exactly');
  assert.ok(!legacy.includes(Buffer.from('\ufffd', 'utf8')), 'no replacement characters');
  const out16 = read('src/Utf16.cs');
  assert.deepEqual([...out16.subarray(0, 2)], [0xff, 0xfe]);
  assert.ok(out16.toString('utf16le').includes('@file-summary'));
  assert.ok(out16.toString('utf16le').endsWith('class U { void Go() { } }\r\n'));
  const outBom = read('src/Bom.cs');
  assert.deepEqual([...outBom.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.ok(outBom.toString('utf8').includes('\r\n'), 'CRLF kept');
  assert.ok(!/[^\r]\n/.test(outBom.toString('utf8')), 'no bare LF in a CRLF file');

  assert.equal(stats.encodings['latin1'], 1);
  assert.equal(stats.encodings['utf16le'], 1);
  assert.ok(stats.excludedDirCount >= 3);
  const report = formatReport(stats, 'Test', [root]);
  assert.match(report, /Why files were skipped/);
  assert.match(report, /\.xyz: 1/);
  assert.match(report, /generated: 1/);

  // removal restores every file byte for byte
  const removal = await runBulk(options([root], { mode: 'remove' }));
  assert.equal(removal.removed, 5);
  assert.deepEqual(read('src/legacy.c'), latinBytes);
  assert.deepEqual(read('src/Utf16.cs'), u16);
  assert.deepEqual(read('src/Bom.cs'), bom);
  assert.equal(read('src/a.c').toString(), 'int a(void) { return 1; }\n');
  fs.rmSync(root, { recursive: true, force: true });
});

test('the cache makes a second scan instant and picks up edits', async () => {
  const root = tmp();
  const cacheFile = path.join(root, '.cache', 'scan.tsv');
  for (let i = 0; i < 30; i++) {
    put(root, `src/f${i}.cpp`, `int f${i}() { return ${i}; }\n`);
  }
  put(root, 'src/min.js', `${'a'.repeat(9000)}\n`);
  const first = new ScanCache(cacheFile, 'sig1');
  await first.load();
  const r1 = await runBulk(options([root], { cache: first }));
  assert.equal(r1.updated, 30);
  assert.equal(r1.cached, 0);

  const second = new ScanCache(cacheFile, 'sig1');
  await second.load();
  assert.ok(second.size >= 31);
  const r2 = await runBulk(options([root], { cache: second }));
  assert.equal(r2.updated, 0);
  assert.equal(r2.cached, 31, 'unchanged files and permanent skips are not even read');

  const file = path.join(root, 'src', 'f7.cpp');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('return 7', 'return 70'));
  const r3cache = new ScanCache(cacheFile, 'sig1');
  await r3cache.load();
  const r3 = await runBulk(options([root], { cache: r3cache }));
  assert.equal(r3.updated, 1);
  assert.equal(r3.cached, 30);

  const other = new ScanCache(cacheFile, 'different-settings');
  await other.load();
  assert.equal(other.size, 0, 'a different signature invalidates the cache');
  fs.rmSync(root, { recursive: true, force: true });
});

test('protected files, cancellation, dry runs and files changed mid-scan are handled', async () => {
  const root = tmp();
  const dirty = put(root, 'a.c', 'int a(void) { return 1; }\n');
  put(root, 'b.c', 'int b(void) { return 2; }\n');
  const protectedRun = await runBulk(options([root], { isProtected: (abs) => abs === dirty }));
  assert.equal(protectedRun.skipped['unsaved-in-editor'], 1);
  assert.equal(fs.readFileSync(dirty, 'utf8'), 'int a(void) { return 1; }\n');
  assert.ok(fs.readFileSync(path.join(root, 'b.c'), 'utf8').includes('@file-summary'));

  const root2 = tmp();
  for (let i = 0; i < 50; i++) {
    put(root2, `f${i}.c`, `int f${i}(void) { return ${i}; }\n`);
  }
  let seen = 0;
  const cancelled = await runBulk(options([root2], { concurrency: 1, isCancelled: () => seen++ > 10 }));
  assert.ok(cancelled.cancelled && cancelled.updated < 50);

  const root3 = tmp();
  const f = put(root3, 'x.c', 'int x(void) { return 1; }\n');
  const dry = await runBulk(options([root3], { dryRun: true }));
  assert.equal(dry.updated, 1);
  assert.equal(fs.readFileSync(f, 'utf8'), 'int x(void) { return 1; }\n');

  const root4 = tmp();
  const g = put(root4, 'y.c', 'int y(void) { return 1; }\n');
  const racing = await runBulk(
    options([root4], {
      describe: async () => {
        fs.writeFileSync(g, 'int y(void) { return 99; } /* edited by the user meanwhile */\n');
        return null;
      },
    })
  );
  assert.equal(racing.skipped['changed-during-scan'], 1);
  assert.ok(fs.readFileSync(g, 'utf8').includes('edited by the user meanwhile'));
  [root, root2, root3, root4].forEach((r) => fs.rmSync(r, { recursive: true, force: true }));
});

test('custom exclude globs and read-only or unreadable situations do not crash the scan', async () => {
  const root = tmp();
  put(root, 'Engine/ThirdParty/zlib/zlib.c', 'int z(void) { return 1; }\n');
  put(root, 'Engine/Core/core.c', 'int c(void) { return 1; }\n');
  const stats = await runBulk(options([root], { excludePatterns: ['**/ThirdParty/**'] }));
  assert.equal(stats.updated, 1);
  assert.ok(!fs.readFileSync(path.join(root, 'Engine/ThirdParty/zlib/zlib.c'), 'utf8').includes('@file-summary'));
  const missing = await runBulk(options([path.join(root, 'does-not-exist')]));
  assert.equal(missing.updated, 0);
  assert.ok(missing.failed >= 1);
  fs.rmSync(root, { recursive: true, force: true });
});
