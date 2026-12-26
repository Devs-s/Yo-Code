/**
 * The pure annotation pipeline: decide whether a file needs a header
 * (`prepare`), then compute the exact text edit (`buildEdit`). Nothing here
 * touches VS Code, so the whole flow is unit-tested.
 */
import { analyze, Facts } from './analyzer';
import { prefixLength } from './commentStyles';
import { Description } from './description';
import { isBinary, isExcludedPath, looksGenerated, looksMinified } from './exclusions';
import {
  computeHash,
  findHeader,
  findInsertion,
  HeaderMatch,
  Insertion,
  stripHeader,
  SummarySource,
} from './header';
import { LanguageSpec, resolveLanguage } from './languages';
import { renderComment } from './commentStyles';
import { renderWithinBudget } from './render';
import { detectEol } from './text';

export type SkipReason =
  | 'excluded'
  | 'empty'
  | 'too-large'
  | 'binary'
  | 'unsupported'
  | 'excluded-language'
  | 'generated'
  | 'minified'
  | 'up-to-date'
  | 'no-insertion-point';

export interface PrepareOptions {
  maxChars: number;
  /** Lower-case language names or VS Code language ids that must be left alone. */
  excludeLanguages: readonly string[];
  /** Replace offline ("static") headers when an AI model is available now. */
  upgradeStatic: boolean;
  /** Regenerate even if the header looks current. */
  force?: boolean;
  /** Line ending to use for new text; detected from the file when omitted. */
  eol?: string;
  /** Workspace / scan root: excluded directory names are only looked for below it. */
  rootPath?: string;
  /** Skip files that look machine-generated (default true). */
  skipGenerated?: boolean;
}

export interface Skipped {
  kind: 'skip';
  reason: SkipReason;
}

export interface Prepared {
  kind: 'ready';
  text: string;
  spec: LanguageSpec;
  eol: string;
  header: HeaderMatch | null;
  insertion: Insertion | null;
  body: string;
  facts: Facts;
}

export interface TextEdit {
  start: number;
  end: number;
  newText: string;
}

const skip = (reason: SkipReason): Skipped => ({ kind: 'skip', reason });

export function prepare(text: string, fsPath: string, languageId: string | undefined, options: PrepareOptions): Prepared | Skipped {
  if (isExcludedPath(fsPath, options.rootPath)) {
    return skip('excluded');
  }
  if (text.trim().length === 0) {
    return skip('empty');
  }
  if (text.length > options.maxChars) {
    return skip('too-large');
  }
  if (isBinary(text)) {
    return skip('binary');
  }

  const spec = resolveLanguage(fsPath, languageId, () => text);
  if (!spec) {
    return skip('unsupported');
  }
  const excluded = options.excludeLanguages.map((value) => value.toLowerCase());
  if (excluded.includes(spec.key) || (languageId !== undefined && excluded.includes(languageId.toLowerCase()))) {
    return skip('excluded-language');
  }
  if (options.skipGenerated !== false && looksGenerated(text)) {
    return skip('generated');
  }
  if (looksMinified(text)) {
    return skip('minified');
  }

  const header = findHeader(text, spec);
  const body = header ? stripHeader(text, header) : text;
  if (body.trim().length === 0) {
    return skip('empty');
  }

  const bodyHash = computeHash(body);
  if (
    header &&
    !options.force &&
    header.hash === bodyHash &&
    !(header.source === 'static' && options.upgradeStatic)
  ) {
    return skip('up-to-date');
  }

  let insertion: Insertion | null = null;
  if (!header) {
    insertion = findInsertion(text, spec);
    if (!insertion) {
      return skip('no-insertion-point');
    }
  }

  return {
    kind: 'ready',
    text,
    spec,
    eol: options.eol ?? detectEol(text),
    header,
    insertion,
    body,
    facts: analyze(body, spec, fsPath),
  };
}

export function applyEdit(text: string, edit: TextEdit): string {
  return text.slice(0, edit.start) + edit.newText + text.slice(edit.end);
}

function makeEdit(
  p: Prepared,
  description: Description,
  source: SummarySource,
  width: number,
  hash: string,
  budget: number | undefined
): TextEdit {
  const { lines } = renderWithinBudget(description, Math.max(30, width - prefixLength(p.spec.style)), hash, source, budget);
  const comment = renderComment(p.spec.style, lines, p.eol);

  if (p.header) {
    const atEof = p.header.end >= p.text.length;
    return { start: p.header.start, end: p.header.end, newText: comment + p.eol + (atEof ? '' : p.eol) };
  }

  const insertion = p.insertion as Insertion;
  const atEnd = insertion.offset >= p.text.length;
  const newText =
    (insertion.needsEol ? p.eol : '') + (insertion.leadingBlank ? p.eol : '') + comment + p.eol + (atEnd ? '' : p.eol);
  return { start: insertion.offset, end: insertion.offset, newText };
}

/**
 * Builds the edit that writes the header. The embedded hash is computed from
 * the body *as it will be after the edit*, so the header is recognised as
 * up to date immediately afterwards (no regeneration loops).
 */
/** Header size limit in lines: 40% of the file's length, at least 40, at most `maxHeaderLines`. */
export function headerBudget(totalLines: number, maxHeaderLines: number | undefined): number | undefined {
  return maxHeaderLines ? Math.min(maxHeaderLines, Math.max(40, Math.ceil(totalLines * 0.4))) : undefined;
}

export function buildEdit(
  p: Prepared,
  description: Description,
  source: SummarySource,
  width: number,
  maxHeaderLines?: number
): { edit: TextEdit; hash: string } {
  const budget = headerBudget(p.facts.totalLines, maxHeaderLines);
  const trial = applyEdit(p.text, makeEdit(p, description, source, width, '00000000', budget));
  const found = findHeader(trial, p.spec);
  const hash = computeHash(found ? stripHeader(trial, found) : trial);
  return { edit: makeEdit(p, description, source, width, hash, budget), hash };
}

/** Edit that deletes an existing header (and the blank line after it). */
export function buildRemoval(text: string, fsPath: string, languageId: string | undefined): TextEdit | null {
  const spec = resolveLanguage(fsPath, languageId, () => text);
  if (!spec) {
    return null;
  }
  const header = findHeader(text, spec);
  return header ? { start: header.start, end: header.end, newText: '' } : null;
}
