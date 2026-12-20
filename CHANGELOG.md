# Change Log

All notable changes to "yo code" (`file-header-comments`) are documented here.
The format follows [Keep a Changelog](http://keepachangelog.com/).

## [0.2.0]

### Added
- **Multi-line descriptions**: summary, how it works, key parts, dependencies and notes, wrapped to a configurable width.
- **Stub detection**: flags empty functions, "not implemented" errors, TODO-only bodies, hard-coded or mock results, and functions that only print or return a success message. Each gets a reason and line number, plus an overall *Status* line.
- **"Needs to work" section**: missing implementations, environment variables, credentials, programs on PATH, network hosts, packages, config files, ports and placeholder values.
- **Zero setup**: works the moment it is installed. Built-in offline static analysis writes the header; a VS Code chat model (for example Copilot) is used automatically when available, and offline headers are upgraded later.
- **Works by just looking at files**: a description is written when a file becomes the active tab, as well as on save.
- **178 languages / about 390 extensions**, special file names, compound extensions (`.blade.php`), content sniffing for `.m` `.v` `.pl`, and shebang detection for extension-less scripts.
- Smart placement: after shebangs, XML/PHP prologs, encoding lines, `@charset`, `swift-tools-version`, Dockerfile directives, `#lang`, Markdown front matter and licence headers.
- Commands: remove from current file, remove all and pause, pause/resume, status bar menu, show log.
- Settings: `enabled`, `annotateOnView`, `useAI`, `detail`, `wrapColumn`, `maxFileKb`, `saveAfterEdit`, `excludeGlobs`, `excludeLanguages` (plus the existing ones).
- Extension icon, generated language list (`docs/LANGUAGES.md`), architecture and developer docs.
- 49 unit tests that run without VS Code (every language is round-tripped), including a fake-VS Code test of the annotator and of activation.

### Changed
- Source reorganised into `core/` (pure logic), `ai/`, `services/`, `commands/`, `ui/` and `test/`. See `docs/ARCHITECTURE.md`.
- Header format v3. Headers from 0.1.0 are recognised and rewritten automatically.
- Built-in packaging: `npm run package` (no `npx` download needed).
- Supports VS Code 1.95 and newer (was 1.150).

### Fixed
- Edits could land in the wrong place if you typed while the model was working.
- Files with unsaved changes were being auto-saved.
- Saves made while a summary was in flight were ignored.
- The header finder could mistake code or documentation that mentions the marker for a header.

## [0.1.0]

- First version: single-line `@file-summary:` comment, written on save or from one command.
