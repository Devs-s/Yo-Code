# yo code

Open a source file and **yo code writes a multi-line description at the top of it**: what the file does, how it works, its key parts, **which functions are stubs or only pretend to work**, and **what the file needs in order to really run**. No commands, no setup, no account required.

Supports **178 languages** and about **390 file extensions**: JavaScript/TypeScript, Python, C/C++, C#, Java, Kotlin, Go, Rust, Swift, PHP, Ruby, Lua, shell/PowerShell/batch, assembly, SQL, HTML/CSS and template languages, Haskell, OCaml, Elixir, Lisp, Fortran, Verilog/VHDL, shaders, Dockerfile/Makefile/CMake and many more. See `docs/LANGUAGES.md`.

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
 *   - sendWelcomeEmail (line 3): Says it worked ("Email sent successfully") but
 *     only prints a message; it does not do the work.
 *   - renderTemplate (line 6): Not implemented: it only raises a "not
 *     implemented" error.
 *   - validateAddress (line 9): Returns a fixed value (true) instead of doing
 *     the real work, so it only appears to succeed.
 *
 * How it works:
 *   It builds on 1 imported module, notably axios.
 *   At runtime it runs asynchronous or concurrent work, talks to the network,
 *   reads environment variables and writes log output.
 *   The file is 15 lines long (15 lines of code, 0% comments).
 *
 * Key parts:
 *   - sendWelcomeEmail: Function at line 3: send welcome email [STUB]
 *   - renderTemplate: Function at line 6: render template [STUB]
 *   - validateAddress: Function at line 9: validate address [STUB]
 *   - loadUsers: Function at line 12: load users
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
 * @summary-hash: ef74d612 (static)
 */

import axios from 'axios';
...
```

Every header has the same sections (empty sections are left out):

| Section | Meaning |
| --- | --- |
| **Summary** | What the file is for. |
| **Status** | How finished the file is, for example "3 of 4 functions are stubs". Only shown when something is unfinished. |
| **Stubs and placeholders** | Each function that is empty, throws "not implemented", only contains a TODO, returns a fixed result, or prints a success message ("sent", "done", "ok") without doing the work, with the reason and line number. |
| **How it works** | Main flow, imports, side effects (files, network, processes, database...). |
| **Key parts** | The important functions, classes and types. Stubs are tagged `[STUB]`. |
| **Needs to work** | Real implementations that are missing, environment variables, API keys, programs on PATH, network hosts, packages, config files, ports, placeholder values to replace. |
| **Depends on** | Imported modules and systems. |
| **Notes** | TODO/FIXME counts, mock data, other caveats. |

## Install

Install the `.vsix` once and you are done:

```powershell
code --install-extension file-header-comments-0.2.0.vsix
```

or in VS Code: Extensions view, `...` menu, **Install from VSIX...**

Then just open files. The description appears a moment after a file becomes the active tab and the file is saved automatically, so it never shows as modified. The status bar item (**yo code**) shows what it is doing; click it for a menu.

## How it works with and without AI

- **Offline (always works):** built-in static analysis extracts imports, declarations, behaviour, stubs and requirements for every supported language. Nothing leaves your machine.
- **With AI (automatic):** if VS Code has a chat model (for example GitHub Copilot signed in), yo code uses it to write richer prose, and still merges in anything the static analysis found that the model missed. The first time, VS Code asks you to allow the extension to use the model.
- Headers written offline are marked `(static)` and are **upgraded automatically** the next time you open the file once an AI model is available.
- If the model is unavailable, denied, or rate limited, yo code quietly falls back to offline analysis and retries later.

Privacy: with AI on, the content of the file (up to `yoCode.maxSnippetChars`) is sent to your chosen chat model provider. Turn that off with `yoCode.useAI`.

## Safe by design

- Never touches files with unsaved changes, and abandons an update if you keep typing while it works.
- Keeps shebangs, `<?xml ?>`, `<?php`, encoding lines, `@charset`, `swift-tools-version`, Dockerfile parser directives, `#lang`, front matter and licence headers where they must stay.
- Skips `node_modules`, build output, lock files, `.env`/keys, minified, generated and binary files, JSON (no comments) and Markdown (by default).
- A header is only recognised when it carries this extension's marker and hash, so ordinary comments are never replaced. Edit a header by hand and it is left alone until the code changes.
- **Remove Summary from Current File** removes a header and leaves that file alone from then on. **Remove All Summaries and Pause** undoes everything.

## Commands

| Command | What it does |
| --- | --- |
| `yo code: Update Summary for Current File` | Write or refresh the description now. |
| `yo code: Sync Summaries Across Workspace` | Describe every supported file (asks first). |
| `yo code: Remove Summary from Current File` | Remove it and opt this file out. |
| `yo code: Remove All Summaries and Pause` | Remove all of them and pause. |
| `yo code: Choose AI Model` | Pick the chat model to use. |
| `yo code: Pause / Resume Automatic Summaries` | Master switch. |
| `yo code: Show Menu` / `Show Log` | Status bar menu and the output log. |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `yoCode.enabled` | `true` | Master switch. |
| `yoCode.annotateOnView` | `true` | Write the description when you open a file. |
| `yoCode.annotateOnSave` | `true` | Refresh it when a file is saved or created. |
| `yoCode.scanOnStartup` | `false` | Describe the whole workspace at startup. |
| `yoCode.useAI` | `true` | Use a chat model when available. |
| `yoCode.modelFamily` | `""` | Preferred model family (empty = a fast one automatically). |
| `yoCode.detail` | `standard` | `brief`, `standard` or `detailed`. |
| `yoCode.wrapColumn` | `80` | Maximum comment line length. |
| `yoCode.maxSnippetChars` | `12000` | Characters of each file sent to the model. |
| `yoCode.maxFileKb` | `512` | Larger files are skipped. |
| `yoCode.saveAfterEdit` | `true` | Save right after writing the header. |
| `yoCode.excludeGlobs` | `[]` | Extra patterns to leave alone. |
| `yoCode.excludeLanguages` | `["markdown"]` | Languages to leave alone. |

## Honest limits

Stub detection is heuristic. It reliably finds empty bodies, "not implemented" errors, TODO-only functions and functions that only print a success message or return a fixed value, in the brace, indentation and `end`-delimited languages. It does not execute your code, and a function that returns a constant on purpose can be flagged. Review the header; it is a prompt, not a verdict. Languages without function detection (for example Haskell, SQL, configuration formats) still get summaries, requirements and TODO counts.

## Developing

See `docs/DEVELOPING.md` and `docs/ARCHITECTURE.md` in the project folder.
