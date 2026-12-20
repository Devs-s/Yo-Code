import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from '../../core/analyzer';
import { describeStatically } from '../../core/description';
import { resolveLanguage } from '../../core/languages';

const facts = (file: string, code: string) => analyze(code, resolveLanguage(file, undefined, () => code)!, file);
const names = (f: ReturnType<typeof facts>) => f.declarations.map((d) => d.name);

test('TypeScript', () => {
  const f = facts('src/a.ts', `/** Loads and caches user profiles. */\nimport fs from 'fs';\nimport { x } from "./x";\nexport interface User { id: number }\nexport class Repo {}\nexport async function load(id: number) { return fetch('http://x'); }\nexport const save = async (u: User) => {};\n`);
  assert.deepEqual(names(f), ['User', 'Repo', 'load', 'save']);
  assert.deepEqual(f.imports, ['fs', './x']);
  assert.ok(f.signals.includes('async') && f.signals.includes('network'));
  assert.match(f.leadingDoc ?? '', /Loads and caches user profiles/);
});

test('Python', () => {
  const f = facts('pkg/tool.py', `"""Command line tool that renames files."""\nimport os, sys\nfrom pathlib import Path\n\nclass Renamer:\n    def run(self):\n        pass\n\ndef main():\n    pass\n\nif __name__ == "__main__":\n    main()\n`);
  assert.deepEqual(names(f), ['Renamer', 'run', 'main']);
  assert.ok(f.imports.includes('pathlib') && f.imports.includes('os'));
  assert.equal(f.entryPoint, '__main__ guard');
  assert.match(f.leadingDoc ?? '', /renames files/);
});

test('Go, Rust, Java, C, C#, Ruby, SQL, Docker, Make, YAML', () => {
  assert.deepEqual(names(facts('a.go', 'package main\nimport (\n\t"fmt"\n\t"net/http"\n)\ntype S struct{}\nfunc (s *S) Run() {}\nfunc main() {}\n')), ['S', 'S.Run', 'main']);
  assert.deepEqual(names(facts('a.rs', 'use std::fs;\npub struct A;\nimpl A {}\npub async fn go() {}\nfn main() {}\n')), ['A', 'A', 'go', 'main']);
  assert.deepEqual(names(facts('A.java', 'import java.util.List;\npublic class A {\n  public static void main(String[] a) {}\n  private int f(int x) {\n  }\n}\n')), ['A', 'main', 'f']);
  assert.deepEqual(names(facts('a.c', '#include <stdio.h>\nstatic int add(int a, int b) {\n return a+b;\n}\nint main(void)\n{\n}\nint proto(int);\n')), ['add', 'main']);
  assert.deepEqual(names(facts('A.cs', 'using System;\nnamespace N {\n public class A {\n  public static void Main(string[] args) {\n  }\n }\n}\n')), ['A', 'Main']);
  assert.deepEqual(names(facts('a.rb', 'require "json"\nmodule M\n  class A\n    def go; end\n  end\nend\n')), ['M', 'A', 'go']);
  assert.deepEqual(names(facts('a.sql', 'CREATE TABLE users (id int);\nCREATE OR REPLACE VIEW v AS SELECT 1;\n')), ['users', 'v']);
  assert.deepEqual(names(facts('Dockerfile', 'FROM node:20\nWORKDIR /app\nCMD ["node","x.js"]\n')), ['node:20', '/app', '["node","x.js"]']);
  assert.deepEqual(names(facts('Makefile', 'all: build\nbuild:\n\tgcc x.c\n')), ['all', 'build']);
  assert.deepEqual(names(facts('a.yml', 'name: ci\non:\n  push:\njobs:\n  a: {}\n')), ['name', 'on', 'jobs']);
});

test('assembly, shell, Lua, Haskell, Lisp, CSS', () => {
  assert.deepEqual(names(facts('a.asm', 'section .text\n_start:\n  mov eax, 1\nhelper:\n  ret\n')), ['_start', 'helper']);
  assert.deepEqual(names(facts('a.sh', '#!/bin/sh\nbuild() {\n  make\n}\nfunction clean { rm -rf out; }\n')), ['build', 'clean']);
  assert.deepEqual(names(facts('a.lua', 'local function a() end\nfunction M.b() end\n')), ['a', 'M.b']);
  assert.deepEqual(names(facts('a.hs', 'module Main where\nimport Data.List\nmain :: IO ()\nmain = pure ()\n')), ['Main', 'main']);
  assert.deepEqual(names(facts('a.lisp', '(defun foo (x) x)\n(defclass bar () ())\n')), ['foo', 'bar']);
  assert.deepEqual(names(facts('a.css', '.a { color: red; }\n#b, .c { margin: 0 }\n')), ['.a', '#b, .c']);
});

test('comment and blank line statistics', () => {
  const f = facts('a.c', '/* one\n two */\n\nint x;\n// three\nint y;\n');
  assert.equal(f.commentLines, 3);
  assert.equal(f.blankLines, 1);
  assert.equal(f.codeLines, 2);
});

test('static description is multi-part and honest', () => {
  const f = facts('src/service/user.ts', `import a from 'a';\nexport class UserService {}\nexport function make() {}\n// TODO: later\n`);
  const d = describeStatically(f, 'standard');
  assert.match(d.summary, /TypeScript source file/);
  assert.match(d.summary, /UserService/);
  assert.ok(d.howItWorks.length >= 2);
  assert.ok(d.keyParts.length === 2);
  assert.deepEqual(d.dependencies, ['a']);
  assert.ok(d.notes.some((n) => n.includes('TODO')));
  assert.equal(describeStatically(f, 'brief').dependencies.length, 0);
});
