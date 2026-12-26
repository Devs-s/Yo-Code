/**
 * Streams the files of a directory tree without holding the whole listing in
 * memory (a 300,000-file project is fine). Skips symlinks, built-in junk
 * folders, .gitignore'd paths and user-excluded paths.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isExcludedDirName } from './exclusions';
import { IgnoreRule, isIgnored, parseGitignore } from './gitignore';

export interface WalkEntry {
  abs: string;
  /** Forward-slash path relative to the scan root. */
  rel: string;
  name: string;
}

export interface WalkOptions {
  root: string;
  respectGitignore: boolean;
  isExcluded?: (rel: string, isDir: boolean) => boolean;
  onExcludedDir?: (rel: string, reason: 'built-in' | 'gitignore' | 'custom') => void;
  onError?: (abs: string, error: unknown) => void;
  isCancelled?: () => boolean;
}

interface Frame {
  abs: string;
  rel: string;
  rules: readonly IgnoreRule[];
}

export async function* walkFiles(options: WalkOptions): AsyncGenerator<WalkEntry> {
  const stack: Frame[] = [{ abs: options.root, rel: '', rules: [] }];
  while (stack.length > 0) {
    if (options.isCancelled?.()) {
      return;
    }
    const frame = stack.pop() as Frame;
    let entries: fs.Dirent[];
    try {
      const dir = await fs.promises.opendir(frame.abs);
      entries = [];
      for await (const entry of dir) {
        entries.push(entry);
      }
    } catch (err) {
      options.onError?.(frame.abs, err);
      continue;
    }

    let rules = frame.rules;
    if (options.respectGitignore && entries.some((e) => e.name === '.gitignore' && e.isFile())) {
      try {
        const text = await fs.promises.readFile(path.join(frame.abs, '.gitignore'), 'utf8');
        const own = parseGitignore(text, frame.rel ? `${frame.rel}/` : '');
        if (own.length > 0) {
          rules = [...rules, ...own];
        }
      } catch {
        // unreadable .gitignore: carry on without it
      }
    }

    const subdirs: Frame[] = [];
    for (const entry of entries) {
      if (entry.isSymbolicLink()) {
        continue;
      }
      const rel = frame.rel ? `${frame.rel}/${entry.name}` : entry.name;
      const abs = path.join(frame.abs, entry.name);
      if (entry.isDirectory()) {
        if (isExcludedDirName(entry.name)) {
          options.onExcludedDir?.(rel, 'built-in');
        } else if (options.isExcluded?.(rel, true)) {
          options.onExcludedDir?.(rel, 'custom');
        } else if (rules.length > 0 && isIgnored(rules, rel, true)) {
          options.onExcludedDir?.(rel, 'gitignore');
        } else {
          subdirs.push({ abs, rel, rules });
        }
      } else if (entry.isFile()) {
        if (options.isExcluded?.(rel, false) || (rules.length > 0 && isIgnored(rules, rel, false))) {
          continue;
        }
        yield { abs, rel, name: entry.name };
      }
    }
    // Depth-first, but keep directory order stable.
    for (let i = subdirs.length - 1; i >= 0; i--) {
      stack.push(subdirs[i]);
    }
  }
}
