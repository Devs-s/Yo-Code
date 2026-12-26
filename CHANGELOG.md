# Change Log

All notable changes to "yo code" (`file-header-comments`) are documented here.
The format follows [Keep a Changelog](http://keepachangelog.com/).

## [0.3.0]

### Added
- **Whole-project scanning that scales**: streams the folder tree straight on disk with a worker pool, no file-count cap. Measured on 306,001 files (one CPU core): 145 s first scan, 7 s re-scan, about 240 MB peak memory.
- **Persistent scan cache**: unchanged files are skipped without being read.
- **.gitignore support**, `yoCode.excludeGlobs`, and a **report** after every scan that says why files were skipped (with example paths), which file types have no known comment syntax, and which folders were excluded.
- **Encoding-safe writes**: UTF-8 (with/without BOM), UTF-16, and legacy ANSI files are written back byte for byte.
- **Sync Summaries in This Folder** command and Explorer menu entry.
- **Comprehensive detail level** (now the default): every function with its signature and its own documentation comment, every TODO/FIXME with its text, error-handling summary, largest functions. Size is capped at 40% of the file (at least 40 lines, at most `yoCode.maxHeaderLines`) and says so when detail is left out.
- **Auto-update from GitHub releases** (`Devs-s/Yo-Code`): verified download (GitHub hosts over HTTPS only, SHA-256 when published, package identity and version check), install, reload prompt. Settings `autoUpdate`, `updateRepository`, `updateCheckHours`; command **Check for Updates**.
- **GitHub Actions**: CI on Linux and Windows, and a Release workflow that publishes the `.vsix` and its checksum whenever `package.json` has a new version. `scripts/release.ps1` bumps, commits and pushes.
- **Function and stub detection for more languages**: Haskell, OCaml, F#, Elm, Clojure, Common Lisp, Scheme, Erlang, Elixir, SQL routines, assembly procedures, Zig/D/Nim/Odin and other keyword languages, Kotlin and Scala expression bodies, and member functions of C++/C#/Java classes. Placeholder values in YAML/TOML/INI.
- **336 languages / 572 extensions** (was 178 / 386), including Arduino, Processing, ABAP, APL, LOLCODE, xBase, Vala, Pike, Bicep and about 100 more. `.cl` is resolved from content (Common Lisp or OpenCL).
- **`yoCode.customLanguages`** to add any language with a one-line rule.
- **Corpus test**: the 1,009-file "Hello World" collection in `Tests/` is round-tripped when present; `npm run test:corpus` prints coverage.

### Fixed
- **Files in projects located under folders named `build`, `bin`, `out`, `obj`, `vendor`...**: the exclusion rule looked at the whole absolute path, so every file of such a project was skipped. It now only considers folders inside the project root.
- **Most C, C++ and C# files skipped in big projects**: the old scan opened every file through the editor, was capped at 20,000 files, and made an AI request per file. Replaced by the disk-level scan above. "Generated file" detection no longer fires on the plain word "generated", and minified detection no longer fires on a single long table line.
- Removing a header also removed a byte-order mark or the file's own leading blank line. Insert and remove are now exact inverses.
- A downloaded file larger than the limit could resolve with a partial body and raise an uncaught error.
- A shebang line indented with spaces made the header land above it.
- Files that are not valid UTF-8 in the editor are no longer saved by the on-open path (they are handled byte-exact by the scan).

### Changed
- Header format v3 (headers from earlier versions are rewritten automatically).
- Header section order: Summary, Status, Stubs, How it works, Key parts, Needs to work, Depends on, Notes.

## [0.2.0]

- Multi-line headers, stub detection, "Needs to work" section, offline analysis with AI upgrade, 178 languages, zero setup.

## [0.1.0]

- First version: single-line `@file-summary:` comment, written on save or from one command.
