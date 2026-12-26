# Architecture

```
src/
  extension.ts            entry point: creates the pieces and wires them together
  constants.ts            command ids, timings, storage keys
  config.ts               typed reader for the yoCode.* settings

  core/                   PURE logic: no "vscode" import, fully unit-tested
    languages.ts          language table (178 languages) + detection (id, name, extension, shebang, content)
    commentStyles.ts      comment syntaxes and safe rendering (escapes */ --> *) etc.
    text.ts               line index, wrapping, hashing, small helpers
    exclusions.ts         paths, generated/minified/binary detection
    header.ts             find / hash / place / remove the header; prolog and licence handling
    analyzer.ts           offline static analysis: imports, declarations, signals, roles
    stubs.ts              finds stub, placeholder and fake-success functions
    requirements.ts       env vars, tools, hosts, packages, credentials, placeholders
    description.ts        the Description model, offline generator, merge and sanitising
    render.ts             Description -> header lines
    aiFormat.ts           prompt builder and parser for model answers
    plan.ts               prepare() decides, buildEdit() computes the exact text edit
    semaphore.ts          limits concurrent AI requests
    gitignore.ts          .gitignore / glob matching (also used for excludeGlobs)
    encoding.ts           byte-exact reading and writing: UTF-8, UTF-16, legacy ANSI
    scanCache.ts          remembers handled files (path, mtime, size) between scans
    walker.ts             streaming directory walker (symlink-safe, gitignore-aware)
    bulk.ts               the whole-project engine: worker pool, cache, report
    update.ts             self-update: versions, safe HTTP, zip reader, verified download

  ai/
    modelProvider.ts      finds a chat model, backs off on errors, reports state
    aiDescriber.ts        sends the prompt, handles timeout and cancellation

  services/
    annotator.ts          the only code that opens documents, applies edits and saves
    triggers.ts           when to annotate: view, save, create, startup, settings
    bulkScan.ts           VS Code side of the whole-project scan (progress, report, AI hook)
    updater.ts            schedules update checks and talks to the user

  commands/index.ts       command registration
  ui/                     logger, status bar, quick-pick menu
  test/
    unit/                 node:test suites (run with: npm run test:unit)
    suite/                integration test for a real VS Code (npm test)
```

## Flow for one file

1. A trigger fires (tab became active, file saved, command run).
2. `Annotator.annotate` skips if disabled, opted out, dirty, excluded or unchanged since last look.
3. `core/plan.prepare` resolves the language, runs exclusion checks, finds an existing header, compares the body hash, and runs `analyze` (declarations, stubs, requirements).
4. If AI is possible, `aiDescriber` asks the model (prompt includes the static findings as hints). The answer is parsed; anything missing from stubs/needs is merged back from static analysis. On any problem the offline `describeStatically` result is used.
5. `plan.buildEdit` renders the header with the right comment syntax, simulates the edit to compute the embedded hash, and returns one text edit.
6. The annotator re-checks the document did not change, applies the edit and saves.

## Key invariants (all tested)

- After writing a header, `prepare()` reports *up to date* (no regeneration loops).
- Removing the header restores the original file byte for byte.
- A header is recognised only if it is a comment, begins with the marker and carries a hash.
- Text from a model can never close the comment, fake the marker or end a line with a backslash.
- Everything in `core/` works on strings and offsets, so it needs no editor to test.

## Header format

```
<comment open>
@file-summary
<summary>

Status:
  <how finished the file is>

Stubs and placeholders:
  - name (line N): problem

How it works:
  ...
Key parts:
  - name: purpose
Needs to work:
  - requirement
Depends on:
  ...
Notes:
  - ...

@summary-hash: 1a2b3c4d (ai|static)
<comment close>
```

The hash covers the file body (header excluded) plus a format version, so changing the code makes the header stale while editing the header text does not. `(static)` marks offline headers, which are replaced when an AI model becomes available.

## Whole-project scans (core/bulk.ts)

A scan never opens editor documents. The walker streams entries, `N` workers pull from it,
each file goes `stat -> cache check -> read -> decode -> prepare -> describe -> buildEdit ->
re-check mtime -> write -> cache`. Because `prepare` and `buildEdit` are the same pure
functions the editor path uses, a scanned file is byte-identical to one written on open.

Directory exclusions (`isExcludedPath(path, root)`) are evaluated on the path *below the scan
root*. Passing the root matters: without it a project living under a folder named `build` or
`bin` would be excluded as a whole.

## Updates (core/update.ts)

`releases/latest` is read without following the redirect (the tag is in the Location header),
the asset is `<package name>-<version>.vsix` under `releases/download/<tag>/`, and an optional
`.sha256` next to it is checked. The package is opened with a small zip reader and must be the
same `name` and `publisher` at exactly the tagged version before VS Code is asked to install it.
