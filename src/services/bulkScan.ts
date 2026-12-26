import * as crypto from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { describeWithAi } from '../ai/aiDescriber';
import { ModelProvider } from '../ai/modelProvider';
import { getSettings, Settings, updateSetting } from '../config';
import { EXTENSION_NAME } from '../constants';
import { BulkStats, formatReport, runBulk } from '../core/bulk';
import { describeStatically, mergeStaticFindings } from '../core/description';
import { ScanCache } from '../core/scanCache';
import { Logger } from '../ui/logger';

export interface ScanDeps {
  context: vscode.ExtensionContext;
  models: ModelProvider;
  log: Logger;
}

const signatureOf = (settings: Settings, version: string): string =>
  crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        version, settings.detail, settings.wrapColumn, settings.maxHeaderLines, settings.maxFileKb, settings.skipGenerated,
        settings.excludeLanguages, settings.excludeGlobs, settings.customLanguages, settings.respectGitignore, settings.bulkUseAI,
      ])
    )
    .digest('hex')
    .slice(0, 16);

function cacheFor(deps: ScanDeps, root: string, settings: Settings): ScanCache {
  const id = crypto.createHash('sha1').update(root.toLowerCase()).digest('hex').slice(0, 12);
  const file = path.join(deps.context.globalStorageUri.fsPath, `scan-cache-${id}.tsv`);
  const version = (deps.context.extension.packageJSON as { version: string }).version;
  return new ScanCache(file, signatureOf(settings, version));
}

/** Paths of files with unsaved edits; refreshed on a timer so the check stays O(1) per file. */
function dirtyTracker(): { has: (abs: string) => boolean; stop: () => void } {
  let dirty = new Set<string>();
  const refresh = (): void => {
    dirty = new Set(vscode.workspace.textDocuments.filter((d) => d.isDirty).map((d) => d.uri.fsPath));
  };
  refresh();
  const timer = setInterval(refresh, 2000);
  return { has: (abs) => dirty.has(abs), stop: () => clearInterval(timer) };
}

export type ScanMode = 'annotate' | 'remove';

/**
 * Scans whole folders straight on disk (no VS Code documents involved), which
 * is what makes projects with hundreds of thousands of files practical.
 */
export async function scanFolders(
  deps: ScanDeps,
  roots: vscode.Uri[],
  mode: ScanMode,
  interactive: boolean
): Promise<BulkStats | undefined> {
  const { log, models } = deps;
  if (roots.length === 0) {
    if (interactive) {
      void vscode.window.showInformationMessage('Open a folder first.');
    }
    return undefined;
  }
  const settings = getSettings();
  const rootPaths = roots.map((r) => r.fsPath);

  if (interactive) {
    const verb = mode === 'annotate' ? 'write or refresh a description comment at the top of every supported source file' : 'remove every yo code description and pause automatic summaries';
    const choice = await vscode.window.showWarningMessage(
      `${EXTENSION_NAME} will ${verb} under:\n${rootPaths.join('\n')}\n\n` +
        'It works directly on disk and handles very large projects (files already up to date are skipped almost instantly). ' +
        'Files with unsaved changes in the editor are left alone. Use source control to review the changes.',
      { modal: true },
      mode === 'annotate' ? 'Start' : 'Remove and pause'
    );
    if (!choice) {
      return undefined;
    }
  }

  if (mode === 'remove') {
    // Pause first so the saves we cause are not summarized again.
    await updateSetting('enabled', false, vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
  }

  const useAi = mode === 'annotate' && settings.bulkUseAI && models.canTry();
  const model = useAi ? await models.acquire() : undefined;
  const tracker = dirtyTracker();
  const stats: BulkStats[] = [];

  await vscode.window.withProgress(
    {
      location: interactive ? vscode.ProgressLocation.Notification : vscode.ProgressLocation.Window,
      title: `${EXTENSION_NAME}: ${mode === 'annotate' ? 'describing files' : 'removing descriptions'}`,
      cancellable: interactive,
    },
    async (progress, token) => {
      for (const root of rootPaths) {
        const cache = mode === 'annotate' ? cacheFor(deps, root, settings) : undefined;
        await cache?.load();
        const result = await runBulk({
          roots: [root],
          mode,
          prepare: { maxChars: settings.maxFileKb * 1024, excludeLanguages: settings.excludeLanguages, skipGenerated: settings.skipGenerated },
          detail: settings.detail,
          wrapColumn: settings.wrapColumn,
          maxHeaderLines: settings.maxHeaderLines,
          respectGitignore: settings.respectGitignore,
          concurrency: settings.bulkConcurrency,
          excludePatterns: settings.excludeGlobs,
          cache,
          isProtected: (abs) => tracker.has(abs),
          isCancelled: () => token.isCancellationRequested,
          describe: model
            ? async (prepared, rel) => {
                const ai = await describeWithAi(model, prepared, rel, settings, token);
                return ai
                  ? { description: mergeStaticFindings(ai, describeStatically(prepared.facts, settings.detail), settings.detail), source: 'ai' as const }
                  : null;
              }
            : undefined,
          onProgress: (s) => {
            const rate = Math.round(s.visited / Math.max(1, s.elapsedMs / 1000));
            progress.report({
              message: `${s.visited.toLocaleString()} files seen, ${(mode === 'annotate' ? s.updated : s.removed).toLocaleString()} ${mode === 'annotate' ? 'written' : 'removed'}, ${s.cached.toLocaleString()} unchanged (${rate}/s)`,
            });
          },
        });
        stats.push(result);
        if (result.cancelled) {
          break;
        }
      }
    }
  );
  tracker.stop();

  const merged = mergeStats(stats);
  const title = mode === 'annotate' ? 'yo code scan report' : 'yo code removal report';
  const report = formatReport(merged, title, rootPaths);
  log.info(report);
  const changed = mode === 'annotate' ? merged.updated : merged.removed;
  const summary = `${EXTENSION_NAME}: ${changed.toLocaleString()} file(s) ${mode === 'annotate' ? 'written' : 'cleaned'}, ${merged.upToDate.toLocaleString()} already up to date, ${merged.cached.toLocaleString()} unchanged${merged.failed ? `, ${merged.failed} failed` : ''}${merged.cancelled ? ' (cancelled)' : ''}.`;
  if (interactive || changed > 0) {
    void vscode.window.showInformationMessage(summary, 'Show report').then(async (choice) => {
      if (choice === 'Show report') {
        const doc = await vscode.workspace.openTextDocument({ content: report, language: 'markdown' });
        await vscode.window.showTextDocument(doc, { preview: true });
      }
    });
  }
  return merged;
}

function mergeStats(list: BulkStats[]): BulkStats {
  const out = list[0];
  for (const next of list.slice(1)) {
    for (const key of ['visited', 'candidates', 'updated', 'upToDate', 'removed', 'cached', 'failed', 'bytesRead', 'excludedDirCount', 'elapsedMs'] as const) {
      out[key] += next[key];
    }
    for (const field of ['skipped', 'unsupportedExt', 'languages', 'encodings'] as const) {
      for (const [k, v] of Object.entries(next[field])) {
        out[field][k] = (out[field][k] ?? 0) + v;
      }
    }
    out.errors.push(...next.errors.slice(0, 25 - out.errors.length));
    out.excludedDirs.push(...next.excludedDirs.slice(0, 40 - out.excludedDirs.length));
    out.cancelled = out.cancelled || next.cancelled;
  }
  return out;
}
