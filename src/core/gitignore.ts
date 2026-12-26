/**
 * A small, dependency-free implementation of .gitignore matching, also used
 * for the user's `excludeGlobs` setting. Supports comments, negation (!),
 * directory-only patterns (trailing /), anchored patterns (leading / or a
 * slash in the middle), *, ?, [...], and ** in all the usual positions.
 */

export interface IgnoreRule {
  re: RegExp;
  negate: boolean;
  dirOnly: boolean;
}

const escapeRe = (c: string): string => c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

function globBody(p: string): string {
  let out = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*') {
      if (p[i + 1] === '*') {
        const prevSlash = i === 0 || p[i - 1] === '/';
        if (prevSlash && p[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 2;
        } else if (prevSlash && i + 2 >= p.length) {
          out += '.*';
          i += 1;
        } else {
          out += '[^/]*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (c === '?') {
      out += '[^/]';
    } else if (c === '[') {
      const end = p.indexOf(']', i + 2);
      if (end > i) {
        let cls = p.slice(i + 1, end).replace(/\\/g, '\\\\');
        if (cls.startsWith('!')) {
          cls = `^${cls.slice(1)}`;
        }
        out += `[${cls}]`;
        i = end;
      } else {
        out += '\\[';
      }
    } else if (c === '\\') {
      out += escapeRe(p[++i] ?? '');
    } else {
      out += escapeRe(c);
    }
  }
  return out;
}

/** Parses the text of a .gitignore located in directory `baseRel` ("" for the root, otherwise "a/b/"). */
export function parseGitignore(content: string, baseRel = ''): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  const base = baseRel ? escapeRe(baseRel) : '';
  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.replace(/(?<!\\)\s+$/, '');
    if (!line || line.startsWith('#')) {
      continue;
    }
    let negate = false;
    if (line.startsWith('!')) {
      negate = true;
      line = line.slice(1);
    } else if (line.startsWith('\\!') || line.startsWith('\\#')) {
      line = line.slice(1);
    }
    let dirOnly = false;
    if (line.endsWith('/')) {
      dirOnly = true;
      line = line.replace(/\/+$/, '');
    }
    if (!line) {
      continue;
    }
    const anchored = line.includes('/');
    if (line.startsWith('/')) {
      line = line.slice(1);
    }
    try {
      const body = globBody(line);
      const source = anchored ? `^${base}${body}$` : `^${base}(?:.*/)?${body}$`;
      rules.push({ re: new RegExp(source), negate, dirOnly });
    } catch {
      // ignore patterns that cannot be compiled
    }
  }
  return rules;
}

/** Last matching rule wins, as in git. `rel` is a forward-slash path relative to the scan root. */
export function isIgnored(rules: readonly IgnoreRule[], rel: string, isDir: boolean): boolean {
  let ignored = false;
  for (const rule of rules) {
    if (rule.dirOnly && !isDir) {
      continue;
    }
    if (rule.re.test(rel)) {
      ignored = !rule.negate;
    }
  }
  return ignored;
}

/** Builds a matcher from user globs such as "**\/vendor/**" or "*.generated.cpp". */
export function makeGlobMatcher(patterns: readonly string[]): (rel: string, isDir: boolean) => boolean {
  const rules = parseGitignore(patterns.join('\n'));
  return rules.length === 0 ? () => false : (rel, isDir) => isIgnored(rules, rel, isDir);
}
