# yo code: developer notes

## What's in the folder

* `package.json` - the extension manifest: commands, settings (`yoCode.*`), activation (`onStartupFinished`) and scripts.
* `src/extension.ts` - the whole extension:
  * comment-style tables (by language ID, file extension and special file names)
  * header detection, body hashing and header formatting
  * the chat model call (`vscode.lm`)
  * `annotateSingleUri` (one file), `annotateWorkspace` (all files), save/create hooks, and `activate` / `deactivate`
* `src/test/extension.test.ts` - checks the commands are registered.
* `.vscode-test.mjs` - test runner config (`@vscode/test-cli`).
* `eslint.config.mjs` - lint rules.
* `.vscodeignore` - files left out of the packaged `.vsix`.
* `Rebuild install.txt` - one-line package and install command.

## Get up and running

* Run `npm install` once, then `npm run watch` in a terminal.
* Press `F5` to open a new window with the extension loaded.
* Open a source file in that window and run **yo code: Update Summary for Current File** from the Command Palette (`Ctrl+Shift+P`).
* Logs appear in the **yo code** output channel. Set breakpoints in `src/extension.ts` to debug.
* After changing code, relaunch from the debug toolbar or reload the test window (`Ctrl+R`).
* A chat model provider (for example GitHub Copilot) must be signed in inside the test window.

## Add support for a language

1. Find its language ID (status bar language picker, or the `languageId` in the debugger) and add it to `STYLES_BY_LANGUAGE_ID`.
2. Add its file extension to `STYLES_BY_EXTENSION`.
3. Pick an existing `CommentStyle` constant, or define a new one as `[prefix, suffix]`.

## Explore the API

* The full API is in `node_modules/@types/vscode/index.d.ts`.
* The language model API used here is `vscode.lm` (`selectChatModels`, `sendRequest`).

## Run tests and lint

* `npm run lint` checks `src` with ESLint.
* `npm test` compiles, lints, then downloads a VS Code build and runs `out/test/**/*.test.js` (needs network the first time).
* Alternatively install the [Extension Test Runner](https://marketplace.visualstudio.com/items?itemName=ms-vscode.extension-test-runner), run the `watch` task and use the Testing view.
* Only files matching `**.test.ts` under `src/test` are picked up.

## Package and install

* See `Rebuild install.txt`.

## Go further

* [Follow UX guidelines](https://code.visualstudio.com/api/ux-guidelines/overview)
* [Bundle the extension](https://code.visualstudio.com/api/working-with-extensions/bundling-extension) to reduce size and startup time.
* [Publish your extension](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)