/**
 * Finding, measuring and removing the generated header comment, and deciding
 * where a new one belongs. Works on plain strings and offsets so it can be
 * tested without VS Code.
 */
import { CommentStyle, lineToken } from './commentStyles';
import { LanguageSpec } from './languages';
import { indexLines, LineInfo, sha8 } from './text';

export const MARKER = '@file-summary';
export const HASH_TAG = '@summary-hash:';
/** Bump when the header layout changes so old headers are regenerated. */
export const FORMAT_SALT = 'yo-code-header-v3';

export type SummarySource = 'ai' | 'static';

export interface HeaderMatch {
  /** Offset of the first character of the header (start of its first line). */
  start: number;
  /** Offset where the following code starts (after trailing blank lines). */
  end: number;
  hash: string | null;
  source: SummarySource | null;
}

export interface Insertion {
  offset: number;
  /** The previous line has no line ending yet (end of file without newline). */
  needsEol: boolean;
  /** Separate the header from a licence block above it with a blank line. */
  leadingBlank: boolean;
}

const HASH_RE = /@summary-hash:\s*([a-f0-9]{8})(?:\s*\((ai|static)\))?/;
const COMMENT_START_RE =
  /^(?:\/\/-|\/\/|\/\*+|\*|#|--|;+|%+|!|'|REM\b|"|\\|-#|<!--|\(\*|\{#|<%#|\{\{!--|@\*|<%--|\{%\s*comment\s*%\}|\{\{--)?\s*/i;
const LICENSE_RE = /copyright|licen[sc]e|spdx-license|all rights reserved|permission is hereby granted/i;
const MAX_SCAN_LINES = 400;
const MAX_PROLOG_LINES = 6;

/** Text of a line with its comment starter removed (uses the language's own token when it is a line style). */
function contentOf(lineText: string, style: CommentStyle): string {
  const trimmed = lineText.trimStart();
  if (style.kind === 'line') {
    const token = lineToken(style);
    if (trimmed.slice(0, token.length).toLowerCase() === token.toLowerCase()) {
      return trimmed.slice(token.length).trimStart();
    }
  }
  return trimmed.replace(COMMENT_START_RE, '');
}

export function computeHash(body: string): string {
  return sha8(`${FORMAT_SALT}\n${body.replace(/\r\n/g, '\n').trim()}`);
}

export function stripHeader(text: string, header: HeaderMatch): string {
  return text.slice(0, header.start) + text.slice(header.end);
}

function isLineComment(style: CommentStyle, lineText: string): boolean {
  if (style.kind !== 'line') {
    return false;
  }
  const token = lineToken(style);
  const trimmed = lineText.trimStart();
  return trimmed.slice(0, token.length).toLowerCase() === token.toLowerCase();
}

/**
 * Finds a header written by this extension. A header is only recognised when
 * it is a real comment, starts with the marker and carries a hash tag; this
 * keeps ordinary code or documentation that merely mentions the marker safe.
 */
export function findHeader(text: string, spec: LanguageSpec): HeaderMatch | null {
  const style = spec.style;
  const lines = indexLines(text);
  const limit = Math.min(lines.length, MAX_SCAN_LINES);
  const lineAt = (i: number): string => text.slice(lines[i].start, lines[i].end);

  for (let i = 0; i < limit; i++) {
    const current = lineAt(i);
    if (!current.includes(MARKER) || !contentOf(current, style).startsWith(MARKER)) {
      continue;
    }

    let first = -1;
    let last = -1;

    if (style.kind === 'line') {
      if (!isLineComment(style, current)) {
        continue;
      }
      first = i;
      last = i;
      for (let j = i; j < lines.length; j++) {
        const t = lineAt(j);
        if (j > i && !isLineComment(style, t)) {
          break;
        }
        last = j;
        if (t.includes(HASH_TAG)) {
          break;
        }
      }
    } else {
      const open = style.open;
      const close = style.close.trim();
      if (current.trimStart().startsWith(open)) {
        first = i;
      } else if (i > 0) {
        const previous = lineAt(i - 1).trim();
        if (previous.startsWith(open) && /^[*!=\-\s]*$/.test(previous.slice(open.length))) {
          first = i - 1;
        }
      }
      if (first < 0) {
        continue;
      }
      for (let j = first; j < Math.min(lines.length, first + 200); j++) {
        const t = lineAt(j);
        const searchFrom = j === first ? t.indexOf(open) + open.length : 0;
        if (t.indexOf(close, searchFrom) !== -1) {
          last = j;
          break;
        }
      }
      if (last < 0) {
        continue;
      }
    }

    const raw = text.slice(lines[first].start, lines[last].end);
    const hashMatch = HASH_RE.exec(raw);
    if (!hashMatch) {
      continue;
    }

    // The header owns exactly one blank line after it (the separator we write); any others belong to the file.
    let next = last + 1;
    if (next < lines.length && lineAt(next).trim() === '') {
      next++;
    }
    return {
      // A byte-order mark in front of the header belongs to the file, not to the header.
      start: lines[first].start + (first === 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0),
      end: next < lines.length ? lines[next].start : text.length,
      hash: hashMatch[1],
      source: (hashMatch[2] as SummarySource | undefined) ?? null,
    };
  }
  return null;
}

function isProlog(spec: LanguageSpec, lineText: string, index: number): boolean {
  return spec.prolog.some((rule) => index <= rule.maxLine && rule.re.test(lineText));
}

/** If the file starts with a licence comment, returns the index of the first line after it. */
function skipLicense(text: string, lines: LineInfo[], from: number, style: CommentStyle): number {
  let i = from;
  while (i < lines.length && text.slice(lines[i].start, lines[i].end).trim() === '') {
    i++;
  }
  if (i >= lines.length) {
    return from;
  }
  const lineAt = (n: number): string => text.slice(lines[n].start, lines[n].end);
  const first = lineAt(i).trimStart();

  const lineTokens: string[] = [];
  if (style.kind === 'line') {
    lineTokens.push(lineToken(style));
  } else if (style.id === 'c') {
    lineTokens.push('//');
  }

  const token = lineTokens.find((t) => first.startsWith(t));
  if (token) {
    let end = i;
    while (end < lines.length && lineAt(end).trimStart().startsWith(token)) {
      end++;
    }
    const runText = text.slice(lines[i].start, lines[end - 1].end);
    return LICENSE_RE.test(runText) && !runText.includes(MARKER) ? end : from;
  }

  if (style.kind === 'block' && first.startsWith(style.open)) {
    const close = style.close.trim();
    for (let j = i; j < Math.min(lines.length, i + 400); j++) {
      const t = lineAt(j);
      const searchFrom = j === i ? t.indexOf(style.open) + style.open.length : 0;
      if (t.indexOf(close, searchFrom) !== -1) {
        const runText = text.slice(lines[i].start, lines[j].end);
        return LICENSE_RE.test(runText) && !runText.includes(MARKER) ? j + 1 : from;
      }
    }
  }
  return from;
}

/**
 * Where a brand new header goes: after the shebang / XML prolog / front matter
 * and after any licence comment. Returns null when the file cannot take one.
 */
export function findInsertion(text: string, spec: LanguageSpec): Insertion | null {
  const lines = indexLines(text);
  if (lines.length === 0) {
    return null;
  }
  const bom = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const lineText = (i: number): string => {
    const raw = text.slice(lines[i].start, lines[i].end);
    return i === 0 && bom ? raw.slice(1) : raw;
  };

  if (spec.skipIfFirstLine?.test(lineText(0))) {
    return null;
  }
  if (spec.requireFirst && !spec.requireFirst.test(lineText(0))) {
    return null;
  }

  let index = 0;
  if (spec.frontMatter && /^---\s*$/.test(lineText(0))) {
    for (let k = 1; k < Math.min(lines.length, 80); k++) {
      if (/^(?:---|\.\.\.)\s*$/.test(lineText(k))) {
        index = k + 1;
        break;
      }
    }
  } else {
    while (index < lines.length && index < MAX_PROLOG_LINES && isProlog(spec, lineText(index), index)) {
      index++;
    }
  }

  let afterLicense = false;
  const afterLic = skipLicense(text, lines, index, spec.style);
  if (afterLic > index) {
    index = afterLic;
    // Place the header after the blank line(s) that already separate the licence from the code.
    let skippedBlank = false;
    while (index < lines.length && text.slice(lines[index].start, lines[index].end).trim() === '') {
      index++;
      skippedBlank = true;
    }
    afterLicense = !skippedBlank;
  }

  const offset = index < lines.length ? (index === 0 ? bom : lines[index].start) : text.length;
  return {
    offset,
    needsEol: offset === text.length && text.length > bom && !text.endsWith('\n'),
    leadingBlank: afterLicense,
  };
}
