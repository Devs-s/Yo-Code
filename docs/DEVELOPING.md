# Developing yo code

```powershell
npm install
npm run compile      # TypeScript -> out/
npm run test:unit    # 49 tests, no VS Code needed
npm run lint
npm test             # unit tests + integration tests in a real VS Code (downloads VS Code once)
npm run docs         # regenerate docs/LANGUAGES.md
npm run package      # build file-header-comments-<version>.vsix
```

Press **F5** to open an Extension Development Host with the extension loaded. Open any source file there; the description appears about a second later. Output goes to the **yo code** channel (`yo code: Show Log`).

One-step rebuild and install: `.\scripts\rebuild-install.ps1`.

## Adding a language

1. Open `src/core/languages.ts` and add one line, for example
   `d('Zig', 'slash', 'generic', ['zig'], ['.zig']);`
   (name, comment style key from `commentStyles.ts`, analyzer family, VS Code language ids, extensions).
2. Special first lines that must stay on top go in `{ prolog: [...] }`.
3. Run `npm run test:unit`; the round-trip test automatically covers the new language.
4. Run `npm run docs`.

## Adding a comment style

Add an entry to `STYLES` in `src/core/commentStyles.ts`. List any character sequences that would end the comment early in its `forbid` list; they are escaped automatically.

## Improving stub detection

`src/core/stubs.ts` holds the heuristics (`NOT_IMPLEMENTED`, `PLACEHOLDER_COMMENT`, `ACTION_VERB`, ...). Add a case to `src/test/unit/stubs.test.ts` first, then adjust.
