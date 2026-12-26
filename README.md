# yo code

Open a source file and **yo code writes a comprehensive description at the top of it**: what the file does, how it works, every function with its signature and documentation, **which functions are stubs or only pretend to work**, and **what the file needs in order to really run**. No commands, no setup, no account.

- **336 languages, 572 file extensions** (C, C++, C#, Java, Kotlin, Go, Rust, Swift, TypeScript, Python, Ruby, PHP, Lua, shell, assembly, SQL, Haskell, Lisp, Erlang, Fortran, Verilog, shaders, Dockerfile and many more). Add any other with one line of settings. See `docs/LANGUAGES.md`.
- **Built for huge projects:** a 306,000-file project is scanned in about 2.5 minutes on one CPU core, and re-scanned in about 7 seconds because unchanged files are skipped without being read.
- **Zero setup:** works offline the moment it is installed. Uses your VS Code chat model (for example GitHub Copilot) automatically when one is available.
- **Updates itself** from the GitHub releases of this repository.

## What you get

```ts
/*
 * @file-summary
 * This TypeScript source file defines 4 functions, including sendWelcomeEmail,
 * renderTemplate and validateAddress.
 *
 * Status:
 *   Mostly unfinished: 3 of 4 functions are stubs or placeholders.
 *
 * Stubs and placeholders:
 *   - sendWelcomeEmail (line 6): Says it worked ("Email sent successfully") but
 *     only prints a message; it does not do the work.
 *   - renderTemplate (line 11): Not implemented: it only raises a "not
 *     implemented" error.
 *   - validateAddress (line 15): Returns a fixed value (true) instead of doing
 *     the real work, so it only appears to succeed.
 *
 * How it works:
 *   It builds on 1 imported module, notably axios.
 *   At runtime it runs asynchronous or concurrent work, talks to the network,
 *   reads environment variables and writes log output.
 *
 * Needs to work:
 *   - Real implementations of: sendWelcomeEmail, renderTemplate,
 *     validateAddress (currently stubs).
 *   - Environment variables: MAIL_API_KEY.
 *   - Network access to: api.mailservice.io.
 *   - Installed packages: axios.
 *
 * Depends on:
 *   axios
 *
 * Notes:
 *   - TODO (line 19): add pagination
 *   - Some detail was left out to keep this header compact.
 *
 * @summary-hash: 84d6518b (static)
 */

import axios from 'axios';
...
```

| Section | Meaning |
| --- | --- |
| **Summary** | What the file is for (taken from the file's own leading documentation when it has one). |
| **Status** | How finished the file is, for example "3 of 4 functions are stubs". Only shown when something is unfinished. |
| **Stubs and placeholders** | Each function that is empty, throws "not implemented", contains only a TODO, returns a fixed result, or prints a success message ("sent", "done", "ok") without doing the work, with the reason and line number. Placeholder values in YAML/TOML/INI files too. |
| **How it works** | Imports, behaviour (files, network, processes, database, threads...), error handling, entry points, the largest functions. |
| **Key parts** | Every important function, class and type with its signature and its own documentation comment. Stubs are tagged `[STUB]`. |
| **Needs to work** | Missing implementations, environment variables, credentials, programs on PATH, network hosts, packages, config files, ports, placeholder values to replace. |
| **Depends on** | Imported modules and systems. |
| **Notes** | Every TODO/FIXME with its text and line number, mock data, caveats. |

### Length: no fixed limit, never unrealistic

The default detail level is `comprehensive`: it says everything it found. To keep a header proportionate it is capped at **40% of the file's own length (never below 40 lines) and at most `yoCode.maxHeaderLines` (400)**. When something has to be cut, the least valuable detail goes first (extra key parts, dependencies, background sentences) while stubs, requirements and TODOs are kept, and the header says that detail was left out.

## Install

```powershell
code --install-extension file-header-comments-0.3.0.vsix
```

or in VS Code: Extensions view, `...` menu, **Install from VSIX...**. Then just open files.

### Automatic updates from GitHub

yo code checks `https://github.com/Devs-s/Yo-Code/releases/latest` (every few hours, using plain release URLs, so the GitHub API rate limit never applies), downloads the new `.vsix`, **verifies it** (HTTPS to GitHub only, SHA-256 if published, and the package must be this extension at the tagged version), installs it and offers a reload.

To ship an update you only push a new version:

1. Bump `version` in `package.json` (or run `.\scripts\release.ps1`).
2. Push to `master`. The **Release** workflow (`.github/workflows/release.yml`) runs the tests, builds the `.vsix` and publishes a GitHub Release with it.
3. Installed copies pick it up on their next check.

Settings: `yoCode.autoUpdate` (`auto`, `ask`, `off`), `yoCode.updateRepository`, `yoCode.updateCheckHours`. Command: **yo code: Check for Updates**. Updates are never applied to a copy you are running from source with F5.

## Scanning a whole project

**yo code: Sync Summaries Across Workspace** (or right-click a folder, **Sync Summaries in This Folder**) works directly on disk, not through editor tabs, so size is not a problem:

- Streams the folder tree (no file-count cap, low memory) and respects every `.gitignore` (`yoCode.respectGitignore`), your `yoCode.excludeGlobs`, and built-in junk folders (`node_modules`, `bin`, `obj`, `build`, `out`, `target`, `.git`, ...), judged **relative to the project root**, so a project that lives inside a folder named `build` is not skipped.
- Processes files in parallel (`yoCode.bulkConcurrency`) and remembers what it did, so a second scan only looks at files that changed.
- Preserves every file's encoding and line endings: UTF-8 with or without BOM, UTF-16, and legacy ANSI/Windows-1252 files are written back byte for byte.
- Leaves files with unsaved changes in the editor alone, and never overwrites a file that changed while it was working.
- Uses offline analysis (fast, free). Files you later open are upgraded to AI-written descriptions automatically if a model is available (`yoCode.bulkUseAI` makes the scan itself use the model).
- Ends with a **report** that says exactly why any file was skipped, with example paths, which file types have no known comment syntax, which folders were excluded, and per-language counts.

Measured on a synthetic 306,001-file project (C, C++, C#, Python, JS plus images, binaries and ignored folders) on a single CPU core: first scan 145 s (221,320 source files written), re-scan 7 s, removal 84 s, peak memory about 240 MB. Multi-core machines are faster at the I/O parts.

## Languages and your own rules

Teach yo code anything it does not know:

```json
"yoCode.customLanguages": [
  { "match": ".xyz", "comment": "//" },
  { "match": "Buildfile", "comment": "#" },
  { "match": ".tpl", "comment": "<!-- -->" }
]
```

`comment` is a line prefix (`//`, `#`, `--`, `;`, `%`) or an open and close pair (`/* */`, `(* *)`). Your rules win over built-in ones.

yo code refuses a few things on purpose: Brainfuck and relatives (every character is code, so a comment would change the program), column-sensitive formats such as COBOL, and ambiguous extensions (`.b`, `.j`, `.e`, `.p`, `.st`, `.cls`...) where guessing wrong would break files.

## AI and privacy

- **Offline (always):** built-in static analysis. Nothing leaves your machine.
- **With AI (automatic):** if VS Code has a chat model, it writes richer prose; anything the analysis found that the model missed is merged back in. VS Code asks you once to allow the extension to use the model.
- Offline headers are marked `(static)` and are upgraded when you open the file with a model available. If the model is unavailable, denied or rate limited, yo code quietly falls back to offline analysis and retries later.
- With AI on, the content of the file (up to `yoCode.maxSnippetChars`) goes to your chat model provider. Turn it off with `yoCode.useAI`.

## Safe by design

- Never touches files with unsaved changes; abandons an update if you keep typing.
- Keeps shebangs, `<?xml`, `<?php`, encoding lines, `@charset`, `swift-tools-version`, Dockerfile directives, `#lang`, `@echo off`, front matter and licence headers where they must stay.
- Skips dependencies, build output, lock files, `.env`/keys, minified, generated (`<auto-generated>`, protoc, Qt moc, designer files) and binary files, JSON and Markdown (by default).
- A header is recognised only when it is a comment that starts with the marker and carries a hash, so ordinary comments are never replaced. Insert and remove are exact inverses: removing headers restores every file byte for byte.
- **Remove Summary from Current File** removes a header and leaves that file alone from then on. **Remove All Summaries and Pause** undoes a whole project.

## Commands

| Command | What it does |
| --- | --- |
| `yo code: Update Summary for Current File` | Write or refresh the description now. |
| `yo code: Sync Summaries Across Workspace` | Scan every supported file (asks first, shows a report). |
| `yo code: Sync Summaries in This Folder` | Same, for one folder (also in the Explorer menu). |
| `yo code: Remove Summary from Current File` | Remove it and opt this file out. |
| `yo code: Remove All Summaries and Pause` | Remove all of them and pause. |
| `yo code: Choose AI Model` | Pick the chat model to use. |
| `yo code: Pause / Resume Automatic Summaries` | Master switch. |
| `yo code: Check for Updates` | Look for a new version now. |
| `yo code: Show Menu` / `Show Log` | Status bar menu and the output log. |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `yoCode.enabled` | `true` | Master switch. |
| `yoCode.annotateOnView` | `true` | Write the description when you open a file. |
| `yoCode.annotateOnSave` | `true` | Refresh it when a file is saved or created. |
| `yoCode.scanOnStartup` | `false` | Scan the workspace at startup (cheap after the first time). |
| `yoCode.detail` | `comprehensive` | `brief`, `standard`, `detailed` or `comprehensive`. |
| `yoCode.maxHeaderLines` | `400` | Upper limit for one header (also capped at 40% of the file). |
| `yoCode.wrapColumn` | `80` | Maximum comment line length. |
| `yoCode.useAI` | `true` | Use a chat model when available. |
| `yoCode.modelFamily` | `""` | Preferred model family (empty = a fast one). |
| `yoCode.maxSnippetChars` | `24000` | Characters of each file sent to the model. |
| `yoCode.maxFileKb` | `512` | Larger files are skipped. |
| `yoCode.saveAfterEdit` | `true` | Save right after writing the header. |
| `yoCode.skipGenerated` | `true` | Leave machine-generated files alone. |
| `yoCode.excludeGlobs` | `[]` | Extra patterns to leave alone, for example `**/ThirdParty/**`. |
| `yoCode.excludeLanguages` | `["markdown"]` | Languages to leave alone. |
| `yoCode.customLanguages` | `[]` | Your own languages (see above). |
| `yoCode.respectGitignore` | `true` | Scans skip what `.gitignore` ignores. |
| `yoCode.bulkConcurrency` | `8` | Files processed in parallel during a scan. |
| `yoCode.bulkUseAI` | `false` | Use the AI model during scans too (slow on big projects). |
| `yoCode.autoUpdate` | `auto` | `auto`, `ask` or `off`. |
| `yoCode.updateRepository` | `Devs-s/Yo-Code` | GitHub `owner/name` that supplies updates. |
| `yoCode.updateCheckHours` | `6` | How often to check for a new version. |

## Implementation status

What is fully implemented and tested (75 automated tests, including a round trip of every language and of the 1,009-file "Hello World" corpus in `Tests/`):

| Area | Status |
| --- | --- |
| Header insert, refresh, detect, remove (exact inverse) in 336 languages | Complete |
| Function and stub detection: brace languages (C, C++, C#, Java, Go, Rust, Swift, PHP, JS/TS, Kotlin, Scala...), indentation languages (Python, Nim, Mojo), `end` languages (Ruby, Lua, Elixir, Julia, Crystal), Haskell/OCaml/F#/Elm, Lisp/Clojure/Scheme, Erlang, SQL routines, assembly procedures, Zig/D/Odin and other keyword languages | Complete |
| Placeholder detection in YAML / TOML / INI | Complete |
| Requirements: env vars, tools, hosts, packages, credentials, config files, ports, placeholders | Complete |
| Whole-project scan: no file cap, gitignore, cache, encodings, report | Complete |
| Self-update from GitHub releases with verification | Complete |
| Release automation (GitHub Actions) | Complete (needs your first push) |

What is heuristic by nature (it is reading code, not running it):

- Stub detection judges function bodies by shape. It reliably finds empty bodies, "not implemented" errors, TODO-only functions, and functions that only print a success message or return a fixed value. A function that returns a constant on purpose can be flagged, and a stub that does something plausible-looking will not be. Treat the header as a prompt to check.
- Languages without a function syntax the detector understands (many esoteric languages) still get summaries, requirements and TODO lists, but no per-function stub analysis.
- 122 of the 1,009 corpus files have no file extension at all and cannot be identified; add them with `yoCode.customLanguages` or a shebang.

## Developing

See `docs/DEVELOPING.md` and `docs/ARCHITECTURE.md`.
