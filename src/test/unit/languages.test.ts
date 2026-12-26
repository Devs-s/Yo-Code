import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { allLanguages, extensionCount, hasKnownName, languageDefinitions, resolveLanguage, setCustomLanguages } from '../../core/languages';

const resolve = (file: string, text = '', id?: string) => resolveLanguage(file, id, () => text)?.name;

test('resolves common languages by extension', () => {
  assert.equal(resolve('a.ts'), 'TypeScript');
  assert.equal(resolve('a.py'), 'Python');
  assert.equal(resolve('a.go'), 'Go');
  assert.equal(resolve('a.rs'), 'Rust');
  assert.equal(resolve('a.cpp'), 'C++');
  assert.equal(resolve('a.cs'), 'C#');
  assert.equal(resolve('a.rb'), 'Ruby');
  assert.equal(resolve('a.lua'), 'Lua');
  assert.equal(resolve('a.sql'), 'SQL');
  assert.equal(resolve('a.asm'), 'Assembly (NASM/MASM/FASM)');
  assert.equal(resolve('a.S'), 'Assembly (GNU)');
  assert.equal(resolve('a.ps1'), 'PowerShell');
  assert.equal(resolve('a.bat'), 'Batch');
});

test('language id wins over extension', () => {
  assert.equal(resolve('script.txt', '', 'python'), 'Python');
  assert.equal(resolve('x.h', '', 'cpp'), 'C++');
});

test('special file names', () => {
  assert.equal(resolve('Dockerfile'), 'Dockerfile');
  assert.equal(resolve('C:\\proj\\Makefile'), 'Makefile');
  assert.equal(resolve('CMakeLists.txt'), 'CMake');
  assert.equal(resolve('Gemfile'), 'Ruby');
  assert.equal(resolve('.bashrc'), 'Shell');
});

test('compound extensions beat single ones', () => {
  assert.equal(resolve('welcome.blade.php'), 'Blade');
  assert.equal(resolve('index.php'), 'PHP');
});

test('ambiguous extensions are sniffed from content', () => {
  assert.equal(resolve('a.m', '#import <Foundation/Foundation.h>\n@interface A\n@end'), 'Objective-C');
  assert.equal(resolve('a.m', 'function y = f(x)\n  y = x;\nend\n'), 'MATLAB');
  assert.equal(resolve('a.v', 'Theorem foo : True.\nProof. trivial. Qed.\n'), 'Coq');
  assert.equal(resolve('a.v', 'module top;\nendmodule\n'), 'Verilog');
  assert.equal(resolve('a.pl', 'use strict;\nmy $x = 1;\n'), 'Perl');
  assert.equal(resolve('a.pl', 'parent(a, b).\nancestor(X, Y) :- parent(X, Y).\n'), 'Prolog');
});

test('shebang detects extension-less scripts', () => {
  assert.equal(resolve('run', '#!/usr/bin/env python3\nprint(1)\n'), 'Python');
  assert.equal(resolve('run', '#!/bin/bash\necho hi\n'), 'Shell');
  assert.equal(resolve('run', '#!/usr/bin/env -S node --flag\n'), 'JavaScript');
  assert.equal(resolve('run', '#!/usr/bin/perl -w\n'), 'Perl');
  assert.equal(resolve('run', '#!/usr/bin/env ruby\n'), 'Ruby');
});

test('unsupported and non-code files are rejected', () => {
  assert.equal(resolve('data.json'), undefined);
  assert.equal(resolve('image.png'), undefined);
  assert.equal(resolve('notes.txt'), undefined);
  assert.equal(resolve('a.ts', '<?xml version="1.0"?><TS></TS>'), undefined);
});

test('the table is big and internally consistent', () => {
  const defs = languageDefinitions();
  assert.ok(defs.length >= 150, `only ${defs.length} languages`);
  assert.ok(extensionCount() >= 350, `only ${extensionCount()} extensions`);
  assert.equal(new Set(allLanguages().map((l) => l.key)).size, allLanguages().length, 'duplicate language names');
  assert.ok(hasKnownName('x/y/main.rs'));
  assert.ok(!hasKnownName('x/y/readme.unknownext'));
});

test('custom languages from settings win over built-ins and can be removed again', () => {
  const rejected = setCustomLanguages([
    { match: '.foo', comment: '//' },
    { match: '.bar', comment: '/* */' },
    { match: '.py', comment: ';' },
    { match: 'Fooscript', comment: '<!-- -->' },
    { match: '.bad', comment: 'letters' },
    { match: '', comment: '#' },
  ]);
  assert.equal(rejected.length, 2);
  assert.equal(resolve('a.foo'), 'Custom (.foo)');
  assert.equal(resolve('x.BAR'), 'Custom (.bar)');
  assert.equal(resolve('a.py'), 'Custom (.py)', 'user rules override built-in ones');
  assert.equal(resolve('Fooscript'), 'Custom (fooscript)');
  assert.equal(resolve('a.bad'), undefined);
  assert.ok(hasKnownName('x/y.foo'));
  setCustomLanguages([]);
  assert.equal(resolve('a.foo'), undefined);
  assert.equal(resolve('a.py'), 'Python');
});

test('newly added languages and ambiguity rules', () => {
  assert.equal(resolve('a.ino'), 'Arduino');
  assert.equal(resolve('a.prg'), 'xBase (Clipper/Harbour/FoxPro)');
  assert.equal(resolve('a.apl'), 'APL');
  assert.equal(resolve('a.lol'), 'LOLCODE');
  assert.equal(resolve('a.vala'), 'Vala / Genie');
  assert.equal(resolve('a.cl', '(defun foo (x) x)\n'), 'Common Lisp');
  assert.equal(resolve('a.cl', '__kernel void k(__global float* a) {}\n'), 'OpenCL');
  assert.equal(resolve('a.bf'), undefined, 'Brainfuck has no safe comment syntax and is never touched');
});
