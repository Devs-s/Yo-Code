/**
 * Small, dependency-free text helpers shared by the pure (non-VS Code) modules.
 */
import * as crypto from 'node:crypto';

export interface LineInfo {
  /** Offset of the first character of the line. */
  start: number;
  /** Offset just after the last character, excluding the line ending. */
  end: number;
  /** Offset of the first character of the next line (or text length). */
  next: number;
}

/** Splits text into lines without copying; understands \n and \r\n. */
export function indexLines(text: string): LineInfo[] {
  const lines: LineInfo[] = [];
  const length = text.length;
  let pos = 0;
  while (pos < length) {
    const nl = text.indexOf('\n', pos);
    if (nl === -1) {
      lines.push({ start: pos, end: length, next: length });
      break;
    }
    const end = nl > pos && text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl;
    lines.push({ start: pos, end, next: nl + 1 });
    pos = nl + 1;
  }
  return lines;
}

export function detectEol(text: string): string {
  const nl = text.indexOf('\n');
  return nl > 0 && text.charCodeAt(nl - 1) === 13 ? '\r\n' : '\n';
}

/** Collapses whitespace and strips control characters so text is safe inside a comment. */
export function cleanText(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Greedy word wrap. `width` is the maximum line length including indentation. */
export function wrapText(text: string, width: number, firstIndent = '', restIndent = firstIndent): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = firstIndent;
  let hasWord = false;
  for (const word of words) {
    const candidate = hasWord ? `${line} ${word}` : `${line}${word}`;
    if (hasWord && candidate.length > width) {
      out.push(line);
      line = `${restIndent}${word}`;
    } else {
      line = candidate;
    }
    hasWord = true;
  }
  if (hasWord) {
    out.push(line);
  }
  return out;
}

/** Keeps the start (70%) and end (30%) of a long text, which is where most structure lives. */
export function truncateMiddle(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const head = Math.floor(maxChars * 0.7);
  const tail = maxChars - head;
  return `${text.slice(0, head)}\n[... middle of file omitted ...]\n${text.slice(text.length - tail)}`;
}

/** "annotateSingleUri" / "annotate_single_uri" -> "annotate single uri". */
export function humanize(identifier: string): string {
  return identifier
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-.$:]+/g, ' ')
    .toLowerCase()
    .trim();
}

export function ensureSentence(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return trimmed;
  }
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

export function capitalize(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

export function sha8(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 8);
}

export function unique<T>(values: Iterable<T>): T[] {
  return [...new Set(values)];
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** "a, b and c" */
export function joinList(items: readonly string[]): string {
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** File name of a path using either / or \ as separator (works for Windows paths on any OS). */
export function baseName(fsPath: string): string {
  const parts = fsPath.split(/[\\/]/);
  return parts[parts.length - 1] ?? '';
}

/** Extension including the dot, lower-case ("" when none). */
export function extName(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx > 0 ? fileName.slice(idx).toLowerCase() : '';
}
