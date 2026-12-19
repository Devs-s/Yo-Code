import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';

const MARKER = '@file-summary:';
const HASH_TAG = '@summary-hash:';
const MAX_SNIPPET_CHARS = 8000;
const MAX_FILE_BYTES = 512 * 1024;
const SAVE_DEBOUNCE_MS = 800;

const EXCLUDE_GLOB =
  '**/{node_modules,dist,build,out,target,bin,obj,.git,.hg,.svn,venv,.venv,__pycache__,.next,.turbo,coverage,.env*}/**';

type CommentStyle = [prefix: string, suffix: string];

const SLASH: CommentStyle = ['// ', ''];
const BLOCK_DOC: CommentStyle = ['/**\n * ', '\n */'];
const C_BLOCK: CommentStyle = ['/* ', ' */'];
const HASH: CommentStyle = ['# ', ''];
const SEMI: CommentStyle = ['; ', ''];
const DASH_DASH: CommentStyle = ['-- ', ''];
const PERCENT: CommentStyle = ['% ', ''];
const BANG: CommentStyle = ['! ', ''];
const HTML: CommentStyle = ['<!-- ', ' -->'];
const BAT: CommentStyle = ['REM ', ''];
const VIM: CommentStyle = ['" ', ''];
const OCAML: CommentStyle = ['(* ', ' *)'];
const PASCAL: CommentStyle = ['{ ', ' }'];
const VB: CommentStyle = ["' ", ''];

const STYLES_BY_LANGUAGE_ID: Record<string, CommentStyle> = {
  asm: SEMI,
  nasm: SEMI,
  arm: SLASH,
  gas: HASH,
  c: C_BLOCK,
  cpp: SLASH,
  'cuda-cpp': SLASH,
  'objective-c': SLASH,
  'objective-cpp': SLASH,
  rust: SLASH,
  zig: SLASH,
  d: SLASH,
  nim: HASH,
  v: SLASH,
  odin: SLASH,
  javascript: BLOCK_DOC,
  javascriptreact: BLOCK_DOC,
  typescript: BLOCK_DOC,
  typescriptreact: BLOCK_DOC,
  python: HASH,
  ruby: HASH,
  perl: HASH,
  perl6: HASH,
  raku: HASH,
  php: SLASH,
  lua: DASH_DASH,
  tcl: HASH,
  julia: HASH,
  r: HASH,
  elixir: HASH,
  crystal: HASH,
  groovy: SLASH,
  dart: SLASH,
  java: BLOCK_DOC,
  kotlin: SLASH,
  scala: SLASH,
  clojure: SEMI,
  csharp: SLASH,
  fsharp: SLASH,
  vb: VB,
  swift: SLASH,
  go: SLASH,
  haskell: DASH_DASH,
  elm: DASH_DASH,
  purescript: DASH_DASH,
  ocaml: OCAML,
  lisp: SEMI,
  scheme: SEMI,
  racket: SEMI,
  erlang: PERCENT,
  prolog: PERCENT,
  fortran: BANG,
  'fortran-modern': BANG,
  ada: DASH_DASH,
  pascal: PASCAL,
  matlab: PERCENT,
  solidity: SLASH,
  vyper: HASH,
  hlsl: SLASH,
  glsl: SLASH,
  wgsl: SLASH,
  verilog: SLASH,
  systemverilog: SLASH,
  vhdl: DASH_DASH,
  shellscript: HASH,
  powershell: HASH,
  bat: BAT,
  awk: HASH,
  makefile: HASH,
  cmake: HASH,
  dockerfile: HASH,
  terraform: HASH,
  hcl: HASH,
  nix: HASH,
  yaml: HASH,
  toml: HASH,
  ini: SEMI,
  properties: HASH,
  graphql: HASH,
  proto3: SLASH,
  sql: DASH_DASH,
  viml: VIM,
  html: HTML,
  xml: HTML,
  svg: HTML,
  markdown: HTML,
  vue: HTML,
  svelte: HTML,
  astro: HTML,
  css: C_BLOCK,
  scss: SLASH,
  sass: SLASH,
  less: SLASH,
  latex: PERCENT,
  tex: PERCENT,
};

const STYLES_BY_EXTENSION: Record<string, CommentStyle> = {
  '.asm': SEMI,
  '.nasm': SEMI,
  '.s': HASH,
  '.S': SLASH,
  '.inc': SEMI,
  '.c': C_BLOCK,
  '.h': C_BLOCK,
  '.cc': SLASH,
  '.cpp': SLASH,
  '.cxx': SLASH,
  '.hh': SLASH,
  '.hpp': SLASH,
  '.hxx': SLASH,
  '.cu': SLASH,
  '.cuh': SLASH,
  '.m': SLASH,
  '.mm': SLASH,
  '.rs': SLASH,
  '.zig': SLASH,
  '.d': SLASH,
  '.nim': HASH,
  '.v': SLASH,
  '.odin': SLASH,
  '.rb': HASH,
  '.rake': HASH,
  '.gemspec': HASH,
  '.py': HASH,
  '.pyw': HASH,
  '.pl': HASH,
  '.pm': HASH,
  '.raku': HASH,
  '.php': SLASH,
  '.lua': DASH_DASH,
  '.tcl': HASH,
  '.jl': HASH,
  '.r': HASH,
  '.R': HASH,
  '.ex': HASH,
  '.exs': HASH,
  '.cr': HASH,
  '.groovy': SLASH,
  '.gradle': SLASH,
  '.dart': SLASH,
  '.js': BLOCK_DOC,
  '.mjs': BLOCK_DOC,
  '.cjs': BLOCK_DOC,
  '.jsx': BLOCK_DOC,
  '.ts': BLOCK_DOC,
  '.mts': BLOCK_DOC,
  '.cts': BLOCK_DOC,
  '.tsx': BLOCK_DOC,
  '.java': BLOCK_DOC,
  '.kt': SLASH,
  '.kts': SLASH,
  '.scala': SLASH,
  '.clj': SEMI,
  '.cljs': SEMI,
  '.cs': SLASH,
  '.fs': SLASH,
  '.fsx': SLASH,
  '.vb': VB,
  '.swift': SLASH,
  '.go': SLASH,
  '.hs': DASH_DASH,
  '.elm': DASH_DASH,
  '.purs': DASH_DASH,
  '.ml': OCAML,
  '.mli': OCAML,
  '.lisp': SEMI,
  '.lsp': SEMI,
  '.scm': SEMI,
  '.rkt': SEMI,
  '.erl': PERCENT,
  '.hrl': PERCENT,
  '.pro': PERCENT,
  '.f': BANG,
  '.f90': BANG,
  '.f95': BANG,
  '.f03': BANG,
  '.adb': DASH_DASH,
  '.ads': DASH_DASH,
  '.pas': PASCAL,
  '.sol': SLASH,
  '.vy': HASH,
  '.hlsl': SLASH,
  '.glsl': SLASH,
  '.vert': SLASH,
  '.frag': SLASH,
  '.wgsl': SLASH,
  '.sv': SLASH,
  '.vhd': DASH_DASH,
  '.vhdl': DASH_DASH,
  '.sh': HASH,
  '.bash': HASH,
  '.zsh': HASH,
  '.fish': HASH,
  '.ps1': HASH,
  '.bat': BAT,
  '.cmd': BAT,
  '.awk': HASH,
  '.cmake': HASH,
  '.tf': HASH,
  '.hcl': HASH,
  '.nix': HASH,
  '.yml': HASH,
  '.yaml': HASH,
  '.toml': HASH,
  '.ini': SEMI,
  '.cfg': SEMI,
  '.graphql': HASH,
  '.gql': HASH,
  '.proto': SLASH,
  '.sql': DASH_DASH,
  '.vim': VIM,
  '.html': HTML,
  '.htm': HTML,
  '.xml': HTML,
  '.svg': HTML,
  '.md': HTML,
  '.vue': HTML,
  '.svelte': HTML,
  '.astro': HTML,
  '.css': C_BLOCK,
  '.scss': SLASH,
  '.sass': SLASH,
  '.less': SLASH,
  '.tex': PERCENT,
};

const SPECIAL_FILENAMES: Record<string, CommentStyle> = {
  makefile: HASH,
  dockerfile: HASH,
  rakefile: HASH,
  gemfile: HASH,
  cmakelists: HASH,
  'cmakelists.txt': HASH,
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const CONFIG_SECTION = 'yoCode';
const MAX_CONSECUTIVE_FAILURES = 3;

// Only treat a line as an existing header if it is a *comment* containing the marker.
// (Prevents matching code such as `const MARKER = '@file-summary:'`.)
const HEADER_LINE_RE = new RegExp(
  `^\\s*(?:\\/\\/|\\/\\*+|\\*|#|;|--|%|!|<!--|REM\\b|"|'|\\(\\*|\\{)\\s*${MARKER}`,
  'i'
);

type AnnotateResult = 'updated' | 'skipped' | 'failed';

const inProgress = new Set<string>();
const rerunAfterFinish = new Set<string>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
let scanRunning = false;
let outputChannel: vscode.OutputChannel;
let statusBar: vscode.StatusBarItem;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getSettings() {
  const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  return {
    annotateOnSave: cfg.get<boolean>('annotateOnSave', true),
    scanOnStartup: cfg.get<boolean>('scanOnStartup', false),
    modelFamily: cfg.get<string>('modelFamily', ''),
    maxSnippetChars: cfg.get<number>('maxSnippetChars', MAX_SNIPPET_CHARS),
  };
}

function log(message: string): void {
  const time = new Date().toISOString().slice(11, 19);
  outputChannel.appendLine(`[${time}] ${message}`);
}

function setIdleStatus(): void {
  statusBar.text = '$(comment) yo code';
  statusBar.tooltip = 'Click to sync @file-summary comments across the workspace';
  statusBar.show();
}

function isExcludedPath(fsPath: string): boolean {
  const normalized = fsPath.replace(/\\/g, '/').toLowerCase();
  if (
    normalized.endsWith('.min.js') ||
    normalized.endsWith('.min.css') ||
    normalized.endsWith('.d.ts') ||
    normalized.endsWith('.vsix') ||
    normalized.endsWith('.map')
  ) {
    return true;
  }
  const baseName = path.basename(normalized);
  if (
    baseName.startsWith('.env') ||
    baseName.endsWith('.pem') ||
    baseName.endsWith('.key') ||
    baseName.endsWith('.lock') ||
    baseName === 'package-lock.json'
  ) {
    return true;
  }
  return /\/(node_modules|dist|build|out|target|bin|obj|\.git|\.hg|\.svn|venv|\.venv|__pycache__|\.next|\.turbo|coverage)\//.test(
    normalized
  );
}

/** Skip machine-generated files; editing them is pointless and they get overwritten. */
function looksGenerated(text: string): boolean {
  const head = text.slice(0, 600).toLowerCase();
  return (
    head.includes('@generated') ||
    head.includes('do not edit') ||
    head.includes('auto-generated') ||
    head.includes('autogenerated') ||
    head.includes('code generated by')
  );
}

function getCommentStyle(fsPath: string, languageId?: string): CommentStyle | null {
  if (languageId && STYLES_BY_LANGUAGE_ID[languageId]) {
    return STYLES_BY_LANGUAGE_ID[languageId];
  }
  const baseName = path.basename(fsPath).toLowerCase();
  if (SPECIAL_FILENAMES[baseName]) {
    return SPECIAL_FILENAMES[baseName];
  }
  const ext = path.extname(fsPath);
  return STYLES_BY_EXTENSION[ext] ?? STYLES_BY_EXTENSION[ext.toLowerCase()] ?? null;
}

function sanitizeSummary(summary: string, style: CommentStyle): string {
  let s = summary
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\*\//g, '* /')
    .replace(/-->/g, '-- >')
    .replace(/\*\)/g, '* )')
    .replace(/\s+/g, ' ')
    .trim()
    // the model sometimes adds its own comment marker
    .replace(/^(?:\/\/+|#+|--|\/\*+|<!--)\s*/, '');
  if (style === PASCAL) {
    s = s.replace(/\}/g, ')');
  }
  return s.slice(0, 200).trim();
}

/** First line where the header should go (after shebang, <?xml, "use strict", Markdown front matter...). */
function getInsertLine(doc: vscode.TextDocument): number {
  let line = 0;
  while (line < Math.min(3, doc.lineCount)) {
    const text = doc.lineAt(line).text.trim();
    if (
      text.startsWith('#!') ||
      text.startsWith('<?xml') ||
      text.startsWith('<?php') ||
      /^#.*coding[:=]\s*[-\w.]+/i.test(text) ||
      text === "'use client';" ||
      text === '"use client";' ||
      text === "'use strict';" ||
      text === '"use strict";'
    ) {
      line++;
      continue;
    }
    break;
  }

  // Markdown front matter must stay on line 1
  if (doc.languageId === 'markdown' && line === 0 && doc.lineAt(0).text.trim() === '---') {
    for (let i = 1; i < Math.min(doc.lineCount, 60); i++) {
      if (doc.lineAt(i).text.trim() === '---') {
        return i + 1;
      }
    }
  }
  return line;
}

function findExistingHeader(doc: vscode.TextDocument): {
  range: vscode.Range;
  hash: string | null;
} | null {
  const startLine = getInsertLine(doc);
  const scanEnd = Math.min(doc.lineCount, startLine + 6);

  for (let i = startLine; i < scanEnd; i++) {
    const lineText = doc.lineAt(i).text;
    if (!HEADER_LINE_RE.test(lineText)) {
      continue;
    }

    let blockStart = i;
    if (i > startLine && doc.lineAt(i - 1).text.trim() === '/**') {
      blockStart = i - 1;
    }

    let blockEnd = i;
    if (blockStart !== i && i + 1 < doc.lineCount && doc.lineAt(i + 1).text.trim() === '*/') {
      blockEnd = i + 1;
    }

    const headerText = doc.getText(
      new vscode.Range(blockStart, 0, blockEnd, doc.lineAt(blockEnd).text.length)
    );
    const hashMatch = headerText.match(new RegExp(`${HASH_TAG}([a-f0-9]{8})`));

    // also swallow the blank line(s) we added after the header
    let deleteEndLine = blockEnd + 1;
    while (deleteEndLine < doc.lineCount && doc.lineAt(deleteEndLine).text.trim() === '') {
      deleteEndLine++;
    }

    const range =
      deleteEndLine < doc.lineCount
        ? new vscode.Range(blockStart, 0, deleteEndLine, 0)
        : new vscode.Range(blockStart, 0, blockEnd, doc.lineAt(blockEnd).text.length);

    return { range, hash: hashMatch ? hashMatch[1] : null };
  }

  return null;
}

/** Text of the document without the existing header. */
function getBodyText(doc: vscode.TextDocument, headerRange: vscode.Range | null): string {
  const fullText = doc.getText();
  if (!headerRange) {
    return fullText;
  }
  return fullText.slice(0, doc.offsetAt(headerRange.start)) + fullText.slice(doc.offsetAt(headerRange.end));
}

function computeBodyHash(body: string): string {
  const normalized = body.replace(/\r\n/g, '\n').trim();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 8);
}

function formatComment(
  doc: vscode.TextDocument,
  style: CommentStyle,
  summary: string,
  hash: string
): string | null {
  const clean = sanitizeSummary(summary, style);
  if (!clean) {
    return null;
  }
  const [prefix, suffix] = style;
  const eol = doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const raw = `${prefix}${MARKER} ${clean} [${HASH_TAG}${hash}]${suffix}\n\n`;
  return raw.replace(/\r?\n/g, eol);
}

// ---------------------------------------------------------------------------
// Language model
// ---------------------------------------------------------------------------

async function resolveModel(): Promise<vscode.LanguageModelChat | undefined> {
  const family = getSettings().modelFamily.trim();
  const models = await vscode.lm.selectChatModels(family ? { family } : undefined);
  return models[0];
}

async function summarizeFile(
  model: vscode.LanguageModelChat,
  doc: vscode.TextDocument,
  bodySnippet: string,
  token: vscode.CancellationToken
): Promise<string> {
  const relPath = vscode.workspace.asRelativePath(doc.uri);
  const prompt = [
    vscode.LanguageModelChatMessage.User(
      `In one plain sentence (max 20 words), explain what file "${relPath}" (${doc.languageId}) ` +
        `does for another developer. Output only the sentence with no quotes or comment markers.\n\n` +
        bodySnippet
    ),
  ];
  const response = await model.sendRequest(
    prompt,
    { justification: 'yo code adds a one-line description comment at the top of source files.' },
    token
  );
  let text = '';
  for await (const chunk of response.text) {
    text += chunk;
  }
  return text;
}

// ---------------------------------------------------------------------------
// Core: annotate one file
// ---------------------------------------------------------------------------

async function annotateSingleUri(
  uri: vscode.Uri,
  token: vscode.CancellationToken,
  cachedModel?: vscode.LanguageModelChat
): Promise<AnnotateResult> {
  if (uri.scheme !== 'file' || isExcludedPath(uri.fsPath)) {
    return 'skipped';
  }

  const key = uri.toString();
  if (inProgress.has(key)) {
    // Something changed while we were busy with this file; look again when done.
    rerunAfterFinish.add(key);
    return 'skipped';
  }

  inProgress.add(key);
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type !== vscode.FileType.File || stat.size === 0 || stat.size > MAX_FILE_BYTES) {
      return 'skipped';
    }

    const doc = await vscode.workspace.openTextDocument(uri);
    const style = getCommentStyle(uri.fsPath, doc.languageId);
    if (!style) {
      return 'skipped';
    }

    // Never touch (or auto-save) a file with unsaved edits.
    if (doc.isDirty) {
      log(`Skipped ${vscode.workspace.asRelativePath(uri)} (unsaved changes)`);
      return 'skipped';
    }

    const fullText = doc.getText();
    if (fullText.includes('\u0000') || fullText.trim().length === 0 || looksGenerated(fullText)) {
      return 'skipped';
    }

    const existing = findExistingHeader(doc);
    const bodyText = getBodyText(doc, existing ? existing.range : null);
    const bodyHash = computeBodyHash(bodyText);
    if (existing && existing.hash === bodyHash) {
      return 'skipped'; // up to date
    }

    const model = cachedModel ?? (await resolveModel());
    if (!model) {
      log('No chat model available.');
      return 'skipped';
    }

    const versionBefore = doc.version;
    const summary = await summarizeFile(
      model,
      doc,
      bodyText.trim().slice(0, getSettings().maxSnippetChars),
      token
    );

    if (token.isCancellationRequested) {
      return 'skipped';
    }
    // The user kept typing while the model was thinking: positions may be stale, so bail out.
    if (doc.version !== versionBefore || doc.isDirty) {
      log(`Skipped ${vscode.workspace.asRelativePath(uri)} (changed while summarizing)`);
      return 'skipped';
    }

    const header = formatComment(doc, style, summary, bodyHash);
    if (!header) {
      return 'skipped';
    }

    const edit = new vscode.WorkspaceEdit();
    if (existing) {
      edit.replace(uri, existing.range, header);
    } else {
      edit.insert(uri, new vscode.Position(getInsertLine(doc), 0), header);
    }

    const applied = await vscode.workspace.applyEdit(edit);
    if (!applied) {
      return 'failed';
    }
    await doc.save();
    log(`${existing ? 'Updated' : 'Added'} summary for ${vscode.workspace.asRelativePath(uri)}`);
    return 'updated';
  } catch (err) {
    if (err instanceof vscode.CancellationError || token.isCancellationRequested) {
      return 'skipped';
    }
    const detail =
      err instanceof vscode.LanguageModelError
        ? `model error (${err.code}): ${err.message}`
        : err instanceof Error
          ? err.message
          : String(err);
    log(`Failed ${vscode.workspace.asRelativePath(uri)}: ${detail}`);
    return 'failed';
  } finally {
    inProgress.delete(key);
    if (rerunAfterFinish.delete(key)) {
      scheduleSaveAnnotation(uri);
    }
  }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

async function annotateWorkspace(interactive: boolean): Promise<void> {
  if (!vscode.workspace.workspaceFolders?.length) {
    if (interactive) {
      void vscode.window.showInformationMessage('Open a folder first.');
    }
    return;
  }
  if (scanRunning) {
    if (interactive) {
      void vscode.window.showInformationMessage('A yo code scan is already running.');
    }
    return;
  }

  const model = await resolveModel();
  if (!model) {
    log('No chat model available.');
    if (interactive) {
      void vscode.window.showErrorMessage(
        'No chat model available. Sign in to GitHub Copilot or another chat model provider.'
      );
    }
    return;
  }

  const found = await vscode.workspace.findFiles('**/*', EXCLUDE_GLOB);
  const files = found.filter((u) => !isExcludedPath(u.fsPath) && getCommentStyle(u.fsPath) !== null);
  if (files.length === 0) {
    if (interactive) {
      void vscode.window.showInformationMessage('No matching source files found.');
    }
    return;
  }

  if (interactive) {
    const choice = await vscode.window.showWarningMessage(
      `yo code will check ${files.length} file(s) and may add or update a summary comment at the top of each. ` +
        `Only new or changed files are sent to the model. Continue?`,
      { modal: true },
      'Continue'
    );
    if (choice !== 'Continue') {
      return;
    }
  }

  scanRunning = true;
  statusBar.text = '$(sync~spin) yo code';
  statusBar.show();
  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'yo code: syncing summary comments',
        cancellable: true,
      },
      async (progress, token) => {
        let updated = 0;
        let failures = 0;
        for (let i = 0; i < files.length; i++) {
          if (token.isCancellationRequested) {
            log('Workspace scan cancelled.');
            break;
          }
          const uri = files[i];
          progress.report({
            message: `${i + 1}/${files.length}: ${vscode.workspace.asRelativePath(uri)}`,
            increment: 100 / files.length,
          });

          const result = await annotateSingleUri(uri, token, model);
          if (result === 'updated') {
            updated++;
            failures = 0;
          } else if (result === 'failed') {
            failures++;
            if (failures >= MAX_CONSECUTIVE_FAILURES) {
              log('Stopping scan after repeated failures (quota, permissions or network?).');
              void vscode.window.showWarningMessage(
                'yo code stopped after repeated model errors. See the "yo code" output for details.'
              );
              break;
            }
          } else {
            failures = 0;
          }
        }
        log(`Workspace scan complete (${updated} updated).`);
        if (updated > 0 || interactive) {
          void vscode.window.showInformationMessage(`yo code updated ${updated} file(s).`);
        }
      }
    );
  } finally {
    scanRunning = false;
    setIdleStatus();
  }
}

async function annotateCurrentFile(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showInformationMessage('Open a file first.');
    return;
  }
  const doc = editor.document;
  if (doc.uri.scheme !== 'file') {
    void vscode.window.showInformationMessage('yo code only works on files saved on disk.');
    return;
  }
  if (doc.isDirty) {
    await doc.save();
  }
  const result = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'yo code: summarizing…', cancellable: true },
    (_progress, token) => annotateSingleUri(doc.uri, token)
  );
  const messages: Record<AnnotateResult, string> = {
    updated: 'Summary comment updated.',
    skipped: 'Nothing to do (already up to date, unsupported file type, excluded, or too large).',
    failed: 'Could not generate a summary. See the "yo code" output for details.',
  };
  void vscode.window.showInformationMessage(messages[result]);
}

interface ModelItem extends vscode.QuickPickItem {
  family: string;
}

async function selectModel(): Promise<void> {
  const models = await vscode.lm.selectChatModels();
  if (models.length === 0) {
    void vscode.window.showErrorMessage(
      'No chat models available. Sign in to GitHub Copilot or another chat model provider.'
    );
    return;
  }
  const items: ModelItem[] = [
    { label: 'Automatic', description: 'Use the first available model', family: '' },
    ...models.map((m) => ({ label: m.name, description: m.family, detail: m.vendor, family: m.family })),
  ];
  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: 'Pick the model used to write file summaries (a small, fast one is fine)',
  });
  if (picked) {
    await vscode.workspace
      .getConfiguration(CONFIG_SECTION)
      .update('modelFamily', picked.family, vscode.ConfigurationTarget.Global);
  }
}

// ---------------------------------------------------------------------------
// Save / create hooks
// ---------------------------------------------------------------------------

function scheduleSaveAnnotation(uri: vscode.Uri): void {
  if (!getSettings().annotateOnSave) {
    return;
  }
  const key = uri.toString();
  const prev = saveTimers.get(key);
  if (prev) {
    clearTimeout(prev);
  }
  const timer = setTimeout(() => {
    saveTimers.delete(key);
    const cts = new vscode.CancellationTokenSource();
    void annotateSingleUri(uri, cts.token).finally(() => cts.dispose());
  }, SAVE_DEBOUNCE_MS);
  saveTimers.set(key, timer);
}

// ---------------------------------------------------------------------------
// Activation
// ---------------------------------------------------------------------------

export function activate(context: vscode.ExtensionContext): void {
  outputChannel = vscode.window.createOutputChannel('yo code');
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = 'yoCode.annotateWorkspace';
  setIdleStatus();

  context.subscriptions.push(
    outputChannel,
    statusBar,
    vscode.commands.registerCommand('yoCode.annotateWorkspace', () => annotateWorkspace(true)),
    vscode.commands.registerCommand('yoCode.annotateCurrentFile', () => annotateCurrentFile()),
    vscode.commands.registerCommand('yoCode.selectModel', () => selectModel()),
    vscode.workspace.onDidSaveTextDocument((doc) => scheduleSaveAnnotation(doc.uri)),
    vscode.workspace.onDidCreateFiles((event) => {
      for (const uri of event.files) {
        scheduleSaveAnnotation(uri);
      }
    })
  );

  if (getSettings().scanOnStartup) {
    void annotateWorkspace(false);
  }
}

export function deactivate(): void {
  for (const timer of saveTimers.values()) {
    clearTimeout(timer);
  }
  saveTimers.clear();
}