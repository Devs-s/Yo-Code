# yo code

Keeps a short `@file-summary:` comment at the top of your source files, explaining what each file does for other developers. The summary is written by the chat model already available in VS Code (for example GitHub Copilot) and uses the right comment style for Assembly, C, C++, Rust, Ruby, TypeScript, Python and many other languages.

```ts
/**
 * @file-summary: Handles user login and session token refresh. [@summary-hash:3fa91c0b]
 */
```

The hash is a fingerprint of the file body. A file is only sent to the model again when its contents actually change.

## Requirements

A chat model provider must be signed in (for example GitHub Copilot). The first request may ask you to allow this extension to use the model.

## Usage

- **Automatic:** save or create a file and its summary is added or refreshed (`yoCode.annotateOnSave`).
- **Current file:** Command Palette (`Ctrl+Shift+P`) -> **yo code: Update Summary for Current File**.
- **Whole workspace:** **yo code: Sync Summary Comments in Workspace** (asks for confirmation first). Also reachable by clicking the status bar item.
- **Pick a model:** **yo code: Choose Model**. A small, fast model is plenty.

Progress and errors are logged in the **yo code** output channel.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `yoCode.annotateOnSave` | `true` | Add or refresh the summary when a file is saved or created. |
| `yoCode.scanOnStartup` | `false` | Scan the whole workspace when VS Code starts. This can send many files to the model. |
| `yoCode.modelFamily` | `""` | Chat model family to use. Empty means the first available model. |
| `yoCode.maxSnippetChars` | `8000` | Maximum characters of each file sent to the model. |

## What gets skipped

- Files with unsaved changes, files over 512 KB and binary files
- Generated files (`@generated`, "do not edit", and similar markers), lock files, `.min.*`, `.d.ts`, `.map`
- `.env*`, `.pem`, `.key`
- `node_modules`, `dist`, `build`, `out`, `target`, `bin`, `obj`, `.git`, virtualenvs and other build or cache folders
- File types without a known comment style (for example JSON)

## Notes

- The extension edits your files. Use version control and review the first run on a small project.
- It is disabled in untrusted workspaces.
- Only the file path and the file contents (up to `maxSnippetChars`) are sent to your chosen model provider.

## Build and install

See `Rebuild install.txt`.