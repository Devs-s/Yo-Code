/**
 * The bulk engine: annotates (or strips) every supported file under one or
 * more roots straight on disk, with a worker pool, a persistent cache and a
 * full report of what happened and why. Pure Node (no VS Code), so it is
 * tested with real temporary directories.
 */
import * as fs from 'node:fs';
import { DetailLevel, describeStatically, Description } from './description';
import { decodeBuffer, encodeText, fitToEncoding } from './encoding';
import { makeGlobMatcher } from './gitignore';
import { SummarySource } from './header';
import { hasKnownName } from './languages';
import { applyEdit, buildEdit, buildRemoval, prepare, Prepared, PrepareOptions } from './plan';
import { ScanCache } from './scanCache';
import { extName } from './text';
import { walkFiles } from './walker';

export interface BulkOptions {
  roots: string[];
  mode: 'annotate' | 'remove';
  prepare: Pick<PrepareOptions, 'maxChars' | 'excludeLanguages' | 'skipGenerated'>;
  detail: DetailLevel;
  wrapColumn: number;
  maxHeaderLines: number;
  respectGitignore: boolean;
  concurrency: number;
  excludePatterns?: string[];
  cache?: ScanCache;
  /** Optional AI writer. Return null to fall back to offline analysis for that file. */
  describe?: (prepared: Prepared, relPath: string) => Promise<{ description: Description; source: SummarySource } | null>;
  /** True for files that must not be touched (open with unsaved edits in the editor). */
  isProtected?: (abs: string) => boolean;
  isCancelled?: () => boolean;
  onProgress?: (stats: BulkStats) => void;
  dryRun?: boolean;
}

export interface BulkStats {
  /** Files seen by the walker (after folder exclusions). */
  visited: number;
  /** Files whose name or shebang says they are source code we support. */
  candidates: number;
  updated: number;
  upToDate: number;
  removed: number;
  /** Candidates skipped instantly because they were unchanged since the last scan. */
  cached: number;
  failed: number;
  skipped: Record<string, number>;
  samples: Record<string, string[]>;
  unsupportedExt: Record<string, number>;
  excludedDirs: string[];
  excludedDirCount: number;
  languages: Record<string, number>;
  encodings: Record<string, number>;
  errors: string[];
  bytesRead: number;
  startedAt: number;
  elapsedMs: number;
  cancelled: boolean;
}

/** Reasons that depend on the file's content only, so the result can be remembered. */
const PERMANENT = new Set([
  'excluded', 'empty', 'too-large', 'binary', 'unsupported', 'excluded-language', 'generated', 'minified', 'no-insertion-point',
]);

export function newStats(): BulkStats {
  return {
    visited: 0, candidates: 0, updated: 0, upToDate: 0, removed: 0, cached: 0, failed: 0,
    skipped: {}, samples: {}, unsupportedExt: {}, excludedDirs: [], excludedDirCount: 0,
    languages: {}, encodings: {}, errors: [], bytesRead: 0, startedAt: Date.now(), elapsedMs: 0, cancelled: false,
  };
}

function bump(record: Record<string, number>, key: string): void {
  record[key] = (record[key] ?? 0) + 1;
}

async function startsWithShebang(abs: string): Promise<boolean> {
  let handle: fs.promises.FileHandle | undefined;
  try {
    handle = await fs.promises.open(abs, 'r');
    const buf = Buffer.alloc(2);
    const { bytesRead } = await handle.read(buf, 0, 2, 0);
    return bytesRead === 2 && buf[0] === 0x23 && buf[1] === 0x21;
  } catch {
    return false;
  } finally {
    await handle?.close();
  }
}

export async function runBulk(options: BulkOptions): Promise<BulkStats> {
  const stats = newStats();
  const matcher = makeGlobMatcher(options.excludePatterns ?? []);
  const maxBytes = options.prepare.maxChars;
  let lastProgress = 0;
  let sinceSave = 0;

  const progress = (force = false): void => {
    const now = Date.now();
    stats.elapsedMs = now - stats.startedAt;
    if (options.onProgress && (force || now - lastProgress > 250)) {
      lastProgress = now;
      options.onProgress(stats);
    }
  };
  const skip = (reason: string, rel: string): void => {
    bump(stats.skipped, reason);
    const list = (stats.samples[reason] ??= []);
    if (list.length < 5) {
      list.push(rel);
    }
  };
  const fail = (rel: string, message: string): void => {
    stats.failed++;
    if (stats.errors.length < 25) {
      stats.errors.push(`${rel}: ${message}`);
    }
  };

  for (const root of options.roots) {
    const rootKey = root.replace(/\\/g, '/');
    const iterator = walkFiles({
      root,
      respectGitignore: options.respectGitignore,
      isExcluded: matcher,
      isCancelled: options.isCancelled,
      onExcludedDir: (rel) => {
        stats.excludedDirCount++;
        if (stats.excludedDirs.length < 40) {
          stats.excludedDirs.push(`${rootKey}/${rel}`);
        }
      },
      onError: (abs, err) => fail(abs, `cannot read folder (${err instanceof Error ? err.message : String(err)})`),
    });

    const handle = async (abs: string, rel: string, name: string): Promise<void> => {
      stats.visited++;
      let known = hasKnownName(abs);
      if (!known) {
        const ext = extName(name);
        if (!ext && !name.includes('.') && (await startsWithShebang(abs))) {
          known = true; // extension-less script: the shebang tells the language later
        } else {
          bump(stats.unsupportedExt, ext || '(no extension)');
          return;
        }
      }
      stats.candidates++;

      const st = await fs.promises.stat(abs);
      const key = abs.replace(/\\/g, '/');
      if (st.size === 0) {
        skip('empty', rel);
        return;
      }
      if (st.size > maxBytes) {
        skip('too-large', rel);
        options.cache?.set(key, st.mtimeMs, st.size);
        return;
      }
      if (options.cache?.has(key, st.mtimeMs, st.size)) {
        stats.cached++;
        return;
      }
      if (options.isProtected?.(abs)) {
        skip('unsaved-in-editor', rel);
        return;
      }

      const buffer = await fs.promises.readFile(abs);
      stats.bytesRead += buffer.length;
      const decoded = decodeBuffer(buffer);
      if ('skip' in decoded) {
        skip('binary', rel);
        options.cache?.set(key, st.mtimeMs, st.size);
        return;
      }
      const { text, encoding } = decoded;

      let newText: string | null = null;
      let languageName = '';
      if (options.mode === 'remove') {
        const edit = buildRemoval(text, abs, undefined);
        if (!edit) {
          options.cache?.set(key, st.mtimeMs, st.size);
          return;
        }
        newText = applyEdit(text, edit);
      } else {
        const prepared = prepare(text, abs, undefined, {
          ...options.prepare,
          rootPath: root,
          upgradeStatic: Boolean(options.describe),
        });
        if (prepared.kind === 'skip') {
          if (prepared.reason === 'up-to-date') {
            stats.upToDate++;
          } else {
            skip(prepared.reason, rel);
          }
          if (prepared.reason === 'up-to-date' || PERMANENT.has(prepared.reason)) {
            options.cache?.set(key, st.mtimeMs, st.size);
          }
          return;
        }
        languageName = prepared.spec.name;
        let description = describeStatically(prepared.facts, options.detail);
        let source: SummarySource = 'static';
        if (options.describe) {
          try {
            const ai = await options.describe(prepared, rel);
            if (ai) {
              description = ai.description;
              source = ai.source;
            }
          } catch {
            // fall back to the offline description
          }
        }
        const { edit } = buildEdit(prepared, description, source, options.wrapColumn, options.maxHeaderLines);
        newText = applyEdit(text, { ...edit, newText: fitToEncoding(edit.newText, encoding) });
      }

      if (options.dryRun) {
        stats[options.mode === 'remove' ? 'removed' : 'updated']++;
        return;
      }

      // Never overwrite a file that changed while we were working on it.
      const again = await fs.promises.stat(abs);
      if (again.mtimeMs !== st.mtimeMs || again.size !== st.size) {
        skip('changed-during-scan', rel);
        return;
      }
      try {
        await fs.promises.writeFile(abs, encodeText(newText, encoding));
      } catch (err) {
        fail(rel, `cannot write (${err instanceof Error ? err.message : String(err)})`);
        return;
      }
      const after = await fs.promises.stat(abs);
      if (options.mode === 'remove') {
        stats.removed++;
        options.cache?.delete(key);
      } else {
        stats.updated++;
        bump(stats.languages, languageName);
        options.cache?.set(key, after.mtimeMs, after.size);
      }
      bump(stats.encodings, encoding);
    };

    const worker = async (): Promise<void> => {
      for (;;) {
        if (options.isCancelled?.()) {
          stats.cancelled = true;
          return;
        }
        const next = await iterator.next();
        if (next.done) {
          return;
        }
        try {
          await handle(next.value.abs, next.value.rel, next.value.name);
        } catch (err) {
          fail(next.value.rel, err instanceof Error ? err.message : String(err));
        }
        progress();
        if (options.cache && ++sinceSave >= 20000) {
          sinceSave = 0;
          await options.cache.save();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, options.concurrency) }, worker));
    if (options.isCancelled?.()) {
      stats.cancelled = true;
      break;
    }
  }

  await options.cache?.save();
  progress(true);
  return stats;
}

/** Human-readable summary, shown after a scan and written to the log. */
export function formatReport(stats: BulkStats, title: string, roots: string[]): string {
  const n = (v: number): string => v.toLocaleString('en-US');
  const secs = Math.max(0.001, stats.elapsedMs / 1000);
  const lines: string[] = [];
  lines.push(`# ${title}`, '');
  lines.push(`Roots: ${roots.join(', ')}`);
  lines.push(`Finished in ${secs.toFixed(1)} s (${n(Math.round(stats.visited / secs))} files/s)${stats.cancelled ? ' - CANCELLED' : ''}`, '');
  lines.push('## Result', '');
  lines.push(`- Files seen: ${n(stats.visited)}`);
  lines.push(`- Supported source files: ${n(stats.candidates)}`);
  lines.push(`- Written: ${n(stats.updated)}${stats.removed ? ` | removed: ${n(stats.removed)}` : ''}`);
  lines.push(`- Already up to date: ${n(stats.upToDate)}`);
  lines.push(`- Unchanged since last scan (cache): ${n(stats.cached)}`);
  lines.push(`- Failed: ${n(stats.failed)}`, '');

  const skipped = Object.entries(stats.skipped).sort((a, b) => b[1] - a[1]);
  if (skipped.length > 0) {
    lines.push('## Why files were skipped', '');
    for (const [reason, count] of skipped) {
      lines.push(`- ${reason}: ${n(count)}`);
      (stats.samples[reason] ?? []).forEach((rel) => lines.push(`    e.g. ${rel}`));
    }
    lines.push('');
  }
  const languages = Object.entries(stats.languages).sort((a, b) => b[1] - a[1]);
  if (languages.length > 0) {
    lines.push('## Files written per language', '');
    languages.slice(0, 40).forEach(([name, count]) => lines.push(`- ${name}: ${n(count)}`));
    lines.push('');
  }
  const unsupported = Object.entries(stats.unsupportedExt)
    .filter(([ext]) => !BINARY_EXTENSIONS.has(ext))
    .sort((a, b) => b[1] - a[1]);
  if (unsupported.length > 0) {
    lines.push('## File types with no known comment syntax', '');
    lines.push('Add any of these with the `yoCode.customLanguages` setting, for example { "match": ".xyz", "comment": "//" }.', '');
    unsupported.slice(0, 30).forEach(([ext, count]) => lines.push(`- ${ext}: ${n(count)}`));
    lines.push('');
  }
  if (stats.excludedDirCount > 0) {
    lines.push(`## Folders skipped (${n(stats.excludedDirCount)})`, '');
    lines.push('Build output, dependencies and .gitignore entries. Use `yoCode.respectGitignore` to change the last rule.', '');
    stats.excludedDirs.slice(0, 20).forEach((dir) => lines.push(`- ${dir}`));
    lines.push('');
  }
  if (Object.keys(stats.encodings).length > 0) {
    lines.push('## File encodings written', '');
    Object.entries(stats.encodings).forEach(([enc, count]) => lines.push(`- ${enc}: ${n(count)}`));
    lines.push('');
  }
  if (stats.errors.length > 0) {
    lines.push('## Errors (first 25)', '');
    stats.errors.forEach((e) => lines.push(`- ${e}`));
    lines.push('');
  }
  return lines.join('\n');
}

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.svg', '.webp', '.tga', '.dds', '.psd', '.mp3', '.wav', '.ogg', '.mp4', '.avi', '.mov',
  '.zip', '.7z', '.rar', '.gz', '.tar', '.bz2', '.dll', '.exe', '.so', '.dylib', '.lib', '.a', '.o', '.obj', '.pdb', '.class', '.jar',
  '.pyc', '.bin', '.dat', '.pak', '.uasset', '.umap', '.fbx', '.blend', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ttf', '.otf', '.woff',
  '.woff2', '.json', '.txt', '.md', '.csv', '.log', '.lock', '.meta', '.sln', '.suo', '.user', '(no extension)',
]);

