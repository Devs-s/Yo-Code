import * as vscode from 'vscode';
import { describeWithAi } from '../ai/aiDescriber';
import { ModelProvider } from '../ai/modelProvider';
import { getSettings } from '../config';
import { OPT_OUT_KEY } from '../constants';
import { describeStatically, Description, mergeStaticFindings } from '../core/description';
import { computeHash, SummarySource } from '../core/header';
import { buildEdit, buildRemoval, prepare, SkipReason, TextEdit } from '../core/plan';
import { StatusBar } from '../ui/statusBar';
import { Logger } from '../ui/logger';

export type Reason = 'view' | 'save' | 'create' | 'scan' | 'command';
export type Outcome = 'updated' | 'skipped' | 'failed' | 'cancelled';

const SELF_SAVE_MS = 4000;

/**
 * Writes (or refreshes, or removes) the header of one file. This is the only
 * place that touches documents; all decisions come from the pure core.
 */
export class Annotator {
  private readonly inProgress = new Set<string>();
  private readonly rerun = new Set<string>();
  /** Document version we already looked at, so tab flipping costs nothing. */
  private readonly checked = new Map<string, number>();
  private readonly upgradeTried = new Set<string>();
  private readonly selfSaves = new Map<string, number>();
  private rerunHandler: ((uri: vscode.Uri) => void) | undefined;
  lastSkipReason: SkipReason | undefined;

  constructor(
    private readonly log: Logger,
    private readonly models: ModelProvider,
    private readonly status: StatusBar,
    private readonly state: vscode.Memento
  ) {}

  onRerun(handler: (uri: vscode.Uri) => void): void {
    this.rerunHandler = handler;
  }

  // ---- opt-out list (files the user removed a header from) ----

  private key(uri: vscode.Uri): string {
    return vscode.workspace.asRelativePath(uri, true);
  }

  isOptedOut(uri: vscode.Uri): boolean {
    return this.state.get<string[]>(OPT_OUT_KEY, []).includes(uri.fsPath);
  }

  async setOptOut(uri: vscode.Uri, value: boolean): Promise<void> {
    const current = new Set(this.state.get<string[]>(OPT_OUT_KEY, []));
    if (value) {
      current.add(uri.fsPath);
    } else {
      current.delete(uri.fsPath);
    }
    await this.state.update(OPT_OUT_KEY, [...current]);
  }

  /** True for a save event caused by our own auto-save. */
  isSelfSave(uri: vscode.Uri): boolean {
    const until = this.selfSaves.get(uri.toString());
    return until !== undefined && until > Date.now();
  }

  // ---- annotate ----

  async annotate(
    uri: vscode.Uri,
    token: vscode.CancellationToken,
    reason: Reason,
    model?: vscode.LanguageModelChat
  ): Promise<Outcome> {
    if (uri.scheme !== 'file') {
      return 'skipped';
    }
    const settings = getSettings();
    const manual = reason === 'command' || reason === 'scan';
    if (!manual && !settings.enabled) {
      return 'skipped';
    }
    if (reason !== 'command' && this.isOptedOut(uri)) {
      return 'skipped';
    }

    const id = uri.toString();
    if (this.inProgress.has(id)) {
      this.rerun.add(id);
      return 'skipped';
    }

    this.inProgress.add(id);
    this.status.begin();
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.type !== vscode.FileType.File || stat.size === 0 || stat.size > settings.maxFileKb * 1024) {
        return 'skipped';
      }

      const doc = await vscode.workspace.openTextDocument(uri);
      if (doc.isDirty) {
        return 'skipped';
      }
      if (reason === 'view' && this.checked.get(id) === doc.version) {
        return 'skipped';
      }
      if (settings.excludeGlobs.some((glob) => vscode.languages.match({ pattern: glob }, doc) > 0)) {
        return 'skipped';
      }

      const text = doc.getText();
      if (text.includes('\uFFFD')) {
        // The file is not valid UTF-8 in this editor; saving would corrupt it.
        this.lastSkipReason = 'unsupported';
        return 'skipped';
      }
      const aiPossible = this.models.canTry();
      const prepared = prepare(text, uri.fsPath, doc.languageId, {
        maxChars: settings.maxFileKb * 1024,
        excludeLanguages: settings.excludeLanguages,
        upgradeStatic: aiPossible && !this.upgradeTried.has(id),
        force: reason === 'command',
        eol: doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n',
        rootPath: vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath,
        skipGenerated: settings.skipGenerated,
      });
      if (prepared.kind === 'skip') {
        this.lastSkipReason = prepared.reason;
        this.checked.set(id, doc.version);
        return 'skipped';
      }

      const version = doc.version;
      const relPath = vscode.workspace.asRelativePath(uri);
      let description: Description | null = null;
      let source: SummarySource = 'static';

      if (aiPossible) {
        const chosen = model ?? (await this.models.acquire());
        if (chosen) {
          try {
            description = await describeWithAi(chosen, prepared, relPath, settings, token);
            if (description) {
              description = mergeStaticFindings(description, describeStatically(prepared.facts, settings.detail), settings.detail);
              source = 'ai';
              this.models.reportSuccess();
            } else {
              this.log.info(`${relPath}: the model answered in an unexpected format; using offline analysis.`);
            }
          } catch (err) {
            if (token.isCancellationRequested || err instanceof vscode.CancellationError) {
              return 'cancelled';
            }
            this.models.reportFailure(err);
          }
          this.upgradeTried.add(id);
        }
      }

      if (token.isCancellationRequested) {
        return 'cancelled';
      }

      const upgradeOnly =
        prepared.header !== null && prepared.header.source === 'static' && prepared.header.hash === computeHash(prepared.body);
      if (!description && upgradeOnly) {
        this.checked.set(id, doc.version);
        return 'skipped'; // nothing better available than what is already there
      }
      description ??= describeStatically(prepared.facts, settings.detail);

      // The user kept typing while we were thinking: positions may be stale.
      if (doc.version !== version || doc.isDirty) {
        return 'skipped';
      }

      const { edit } = buildEdit(prepared, description, source, settings.wrapColumn, settings.maxHeaderLines);
      if (!(await this.apply(doc, edit))) {
        return 'failed';
      }
      if (settings.saveAfterEdit) {
        this.selfSaves.set(id, Date.now() + SELF_SAVE_MS);
        await doc.save();
      }
      this.checked.set(id, doc.version);
      this.log.info(`${prepared.header ? 'Updated' : 'Added'} ${source === 'ai' ? 'AI' : 'offline'} summary: ${relPath}`);
      return 'updated';
    } catch (err) {
      this.log.info(`Failed ${this.key(uri)}: ${err instanceof Error ? err.message : String(err)}`);
      return 'failed';
    } finally {
      this.inProgress.delete(id);
      this.status.end();
      if (this.rerun.delete(id)) {
        this.rerunHandler?.(uri);
      }
    }
  }

  private async apply(doc: vscode.TextDocument, edit: TextEdit): Promise<boolean> {
    const we = new vscode.WorkspaceEdit();
    we.replace(doc.uri, new vscode.Range(doc.positionAt(edit.start), doc.positionAt(edit.end)), edit.newText);
    return vscode.workspace.applyEdit(we);
  }

  // ---- remove ----

  async remove(uri: vscode.Uri): Promise<'removed' | 'none' | 'failed'> {
    try {
      const doc = await vscode.workspace.openTextDocument(uri);
      const wasDirty = doc.isDirty;
      const edit = buildRemoval(doc.getText(), uri.fsPath, doc.languageId);
      if (!edit) {
        return 'none';
      }
      if (!(await this.apply(doc, edit))) {
        return 'failed';
      }
      if (!wasDirty) {
        this.selfSaves.set(uri.toString(), Date.now() + SELF_SAVE_MS);
        await doc.save();
      }
      this.checked.delete(uri.toString());
      this.log.info(`Removed summary: ${this.key(uri)}`);
      return 'removed';
    } catch (err) {
      this.log.info(`Failed to remove ${this.key(uri)}: ${err instanceof Error ? err.message : String(err)}`);
      return 'failed';
    }
  }
}
