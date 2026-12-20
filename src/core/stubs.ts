/**
 * Finds functions that look finished but are not: empty bodies, "not
 * implemented" errors, placeholder comments, and functions that only print a
 * success message or return a fixed value. Works on the text of the function
 * body for brace, indentation and `end`-delimited languages.
 */
import type { Declaration } from './analyzer';
import type { Family } from './languages';
import { humanize } from './text';

export type StubKind = 'not-implemented' | 'empty' | 'placeholder' | 'fake';

export interface StubFinding {
  name: string;
  line: number;
  kind: StubKind;
  problem: string;
}

export interface StubContext {
  family: Family;
  /** True when a trimmed, lower-cased line is a comment in this language. */
  isComment: (lowerTrimmed: string) => boolean;
  /** Test files are full of intentional no-op helpers; they are not analysed. */
  isTest: boolean;
}

const BRACE_FAMILIES: ReadonlySet<Family> = new Set(['js', 'go', 'rust', 'jvm', 'csharp', 'c', 'swift', 'php', 'shell', 'ps', 'perl']);
const END_FAMILIES: ReadonlySet<Family> = new Set(['ruby', 'lua', 'elixir', 'julia']);
const FUNCTION_KINDS = new Set(['function', 'method']);

const NOT_IMPLEMENTED =
  /not\s*(?:yet\s*)?implemented|unimplemented|NotImplemented\w*|\btodo!\s*\(|\bTODO\s*\(\s*\)|\bfatalError\s*\(\s*["'][^"']*(?:implement|todo)|UnsupportedOperationException|\?\?\?|\bunreachable!\s*\(|\bNYI\b|not\s+supported\s+yet|coming\s+soon|\bundefined\s*;?\s*$/i;
const PLACEHOLDER_COMMENT =
  /\b(stub|placeholder|mock(?:ed)?|dummy|fake|hard-?coded|simulat\w+|temporary|for now|not (?:yet )?(?:implemented|done)|implement (?:me|this|later|here)|todo|fixme|to be implemented|tbd)\b/i;
const INTENTIONAL = /no-?op|nothing to do|intentionally|deliberately|on purpose|not needed|nothing needed|optional|override/i;
const BENIGN_EMPTY = /^(constructor|__init__|init|initialize|dispose|close|deactivate|destroy|teardown|setup|noop|no_op|__del__|__enter__|__exit__|__post_init__)$/i;
const GETTERISH = /^(get|is|has|can|should|to|default|name|id|kind|type|version|count|size|length|label|title|description|value|min|max|supports|matches|equals|hash|as)/i;
const ACTION_VERB =
  /^(send|connect|upload|download|save|write|load|init|initiali[sz]e|start|stop|fetch|run|execute|process|sync|authenticate|login|logout|validate|verify|charge|pay|encrypt|decrypt|train|predict|render|build|compile|parse|open|read|create|delete|remove|update|insert|publish|deploy|install|register|notify|submit|handle|apply|generate|convert|import|export|transfer|calculate|compute|search|query|check)/i;
const SUCCESS_WORD = /\b(ok|okay|success\w*|done|complete\w*|working|works|started|initiali[sz]ed|finished|saved|sent|connected|loaded|ready|running|passed|fine|healthy)\b/i;

const LITERAL = String.raw`(?:true|false|True|False|nil|null|None|undefined|-?\d+(?:\.\d+)?|""|''|` + '``' + String.raw`|"[^"]{0,60}"|'[^']{0,60}'|\{\s*\}|\[\s*\]|\{[^{}]{0,100}\}|Ok\(\s*(?:\(\s*\))?\s*\)|Some\(\s*\)|:ok|\$true|\$false|0)`;
const RETURN_LITERAL = new RegExp(String.raw`^return\s*\(?\s*${LITERAL}\s*\)?\s*;?$`, 'i');
const BARE_LITERAL = new RegExp(String.raw`^${LITERAL}\s*;?$`, 'i');
const LOG_LINE = /^(?:console\.(?:log|info|warn)|print|println!?|puts|echo|printf|System\.out\.println|fmt\.Print(?:ln|f)?|Write-(?:Host|Output)|logger?\.\w+|log\.\w+|Console\.WriteLine|NSLog|Debug\.Log|IO\.puts|logging\.\w+)\b/i;
const SLEEP_LINE = /(?:sleep|setTimeout|delay|wait)\s*\(/i;
const NOTHING = /^(?:;|pass|\.\.\.|return;?|return\s+None;?|\{|\}|end|nop|:)$/;

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** Blanks the inside of string literals and drops trailing line comments, keeping string length. */
function mask(line: string, lineComment: '//' | '#' | null): string {
  let out = '';
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') {
        out += '  ';
        i++;
      } else if (ch === quote) {
        quote = '';
        out += ch;
      } else {
        out += ' ';
      }
      continue;
    }
    if (lineComment && line.startsWith(lineComment, i)) {
      out += ' '.repeat(line.length - i);
      break;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    }
    out += ch;
  }
  return out;
}

function lineCommentOf(family: Family): '//' | '#' | null {
  if (family === 'shell' || family === 'perl' || family === 'ps') {
    return '#';
  }
  return family === 'php' || BRACE_FAMILIES.has(family) ? '//' : null;
}

function braceBody(lines: string[], start: number, family: Family): string[] | null {
  const comment = lineCommentOf(family);
  let depth = 0;
  let parens = 0;
  let started = false;
  const out: string[] = [];
  for (let i = start; i < Math.min(lines.length, start + 400); i++) {
    if (!started && i - start > 6) {
      return null;
    }
    const raw = lines[i];
    const masked = mask(raw, comment);
    let current = '';
    for (let j = 0; j < raw.length; j++) {
      const ch = masked[j];
      if (!started) {
        if (ch === '(') {
          parens++;
        } else if (ch === ')') {
          parens--;
        } else if (parens <= 0 && ch === '{') {
          started = true;
          depth = 1;
        } else if (parens <= 0 && ch === ';') {
          return null; // declaration without a body
        } else if (parens <= 0 && ch === '=' && masked[j + 1] === '>' && !masked.slice(j + 2).trimStart().startsWith('{')) {
          return [raw.slice(j + 2).trim().replace(/;$/, '').replace(/^\((.*)\)$/, '$1').trim()];
        }
        continue;
      }
      if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          out.push(current);
          return out;
        }
      }
      current += raw[j];
    }
    if (started) {
      out.push(current);
    }
  }
  return started ? out : null;
}

function indentBody(lines: string[], start: number): string[] | null {
  const declIndent = indentOf(lines[start]);
  let depth = 0;
  let sigEnd = start;
  for (let i = start; i < Math.min(lines.length, start + 12); i++) {
    const masked = mask(lines[i], '#');
    for (const ch of masked) {
      depth += ch === '(' || ch === '[' ? 1 : ch === ')' || ch === ']' ? -1 : 0;
    }
    if (depth <= 0 && masked.includes(':')) {
      sigEnd = i;
      break;
    }
  }
  const sigMasked = mask(lines[sigEnd], '#');
  const colon = sigMasked.lastIndexOf(':');
  const rest = colon >= 0 ? lines[sigEnd].slice(colon + 1).trim() : '';
  const body: string[] = rest && !rest.startsWith('#') ? [rest] : [];
  for (let i = sigEnd + 1; i < Math.min(lines.length, sigEnd + 400); i++) {
    const line = lines[i];
    if (line.trim() === '') {
      body.push('');
      continue;
    }
    if (indentOf(line) <= declIndent) {
      break;
    }
    body.push(line);
  }
  return body;
}

function endBody(lines: string[], start: number): string[] | null {
  const first = lines[start];
  const doBlock = /,\s*do:\s*(.*)$/.exec(first);
  if (doBlock) {
    return [doBlock[1]];
  }
  const oneLiner = /(?:;|\))\s*(.*?)\s*\bend\s*$/.exec(first);
  if (oneLiner) {
    return [oneLiner[1]];
  }
  const declIndent = indentOf(first);
  const body: string[] = [];
  for (let i = start + 1; i < Math.min(lines.length, start + 400); i++) {
    const line = lines[i];
    if (/^\s*end\b/.test(line) && indentOf(line) <= declIndent) {
      return body;
    }
    body.push(line);
  }
  return null;
}

function extractBody(lines: string[], start: number, family: Family): string[] | null {
  if (family === 'py') {
    return indentBody(lines, start);
  }
  if (END_FAMILIES.has(family)) {
    return endBody(lines, start);
  }
  if (BRACE_FAMILIES.has(family)) {
    return braceBody(lines, start, family);
  }
  return null;
}

function stripPythonDocstring(body: string[]): { code: string[]; docs: string[] } {
  const text = body.join('\n');
  const doc = /^\s*[rRuUbB]?("""|''')([\s\S]*?)\1/.exec(text);
  if (!doc) {
    return { code: body, docs: [] };
  }
  return { code: text.slice(doc[0].length).split('\n'), docs: [doc[2]] };
}

/** Splits a body into code statements and comment text. */
function splitBody(body: string[], ctx: StubContext): { code: string[]; comments: string } {
  let docs: string[] = [];
  let lines = body;
  if (ctx.family === 'py') {
    const stripped = stripPythonDocstring(body);
    lines = stripped.code;
    docs = stripped.docs;
  }
  const code: string[] = [];
  const comments: string[] = [...docs];
  let inBlock = false;
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) {
      continue;
    }
    if (inBlock) {
      comments.push(t);
      if (/\*\/|-->|\*\)/.test(t)) {
        inBlock = false;
      }
      continue;
    }
    if (/^\/\*/.test(t)) {
      comments.push(t);
      inBlock = !/\*\//.test(t);
      continue;
    }
    if (ctx.isComment(t.toLowerCase())) {
      comments.push(t);
      continue;
    }
    code.push(t.replace(/\s+(?:\/\/|#)\s.*$/, ''));
  }
  return { code, comments: comments.join(' ') };
}

function firstString(lines: string[]): string | null {
  const m = /["'`]([^"'`]{2,60})["'`]/.exec(lines.join(' '));
  return m ? m[1] : null;
}

function classify(name: string, line: number, body: string[], ctx: StubContext, abstractLike: boolean): StubFinding | null {
  const { code, comments } = splitBody(body, ctx);
  const meaningful = code.filter((c) => !NOTHING.test(c));
  const joined = code.join('\n');
  const finding = (kind: StubKind, problem: string): StubFinding => ({ name, line, kind, problem });

  if (abstractLike) {
    return null;
  }

  if (meaningful.length <= 6 && NOT_IMPLEMENTED.test(joined)) {
    return finding('not-implemented', 'Not implemented: it only raises a "not implemented" error.');
  }

  if (meaningful.length === 0) {
    if (BENIGN_EMPTY.test(name) || INTENTIONAL.test(comments)) {
      return null;
    }
    if (PLACEHOLDER_COMMENT.test(comments)) {
      return finding('placeholder', 'Placeholder: contains only a TODO/stub comment and no working code.');
    }
    return finding('empty', 'Empty body: it does nothing yet.');
  }

  if (meaningful.length <= 4 && PLACEHOLDER_COMMENT.test(comments) && !INTENTIONAL.test(comments)) {
    return finding('placeholder', `Placeholder: marked as temporary or unfinished in a comment and has only ${meaningful.length} trivial statement(s).`);
  }

  if (meaningful.length <= 3) {
    const isLog = (c: string): boolean => LOG_LINE.test(c);
    const isReturn = (c: string): boolean => RETURN_LITERAL.test(c) || BARE_LITERAL.test(c);
    const isSleep = (c: string): boolean => SLEEP_LINE.test(c) && !/=/.test(c.replace(/=>/g, ''));
    if (meaningful.every((c) => isLog(c) || isReturn(c) || isSleep(c))) {
      const logs = meaningful.filter(isLog);
      const returns = meaningful.filter(isReturn);
      const sleeps = meaningful.filter(isSleep);
      const message = firstString(logs);
      const claimsSuccess = (message !== null && SUCCESS_WORD.test(message)) || returns.some((r) => SUCCESS_WORD.test(r) || /\b(?:true|True|\$true|Ok|:ok)\b/.test(r));
      if (sleeps.length > 0) {
        return finding('fake', 'Only simulates work (waits, prints, or returns a fixed result); nothing real happens.');
      }
      if (logs.length > 0 && returns.length === 0 && message !== null && claimsSuccess) {
        return finding('fake', `Says it worked ("${message}") but only prints a message; it does not do the work.`);
      }
      if (logs.length > 0 && returns.length > 0 && claimsSuccess) {
        return finding('fake', `Prints a success message${message ? ` ("${message}")` : ''} and returns a fixed value without doing the work.`);
      }
      const shortName = name.split(/[.:]+/).pop() ?? name;
      const suspicious = !GETTERISH.test(shortName) && (claimsSuccess || ACTION_VERB.test(shortName));
      if (logs.length === 0 && returns.length === 1 && (suspicious || PLACEHOLDER_COMMENT.test(comments))) {
        const literal = returns[0].replace(/^return\s*/i, '').replace(/;$/, '').trim();
        return finding('fake', `Returns a fixed value (${literal.slice(0, 40)}) instead of doing the real work${claimsSuccess ? ', so it only appears to succeed' : ''}.`);
      }
    }
  }
  return null;
}

/** Looks at every function-like declaration and reports the ones that are not really implemented. */
export function detectStubs(
  lines: string[],
  declarations: Declaration[],
  ctx: StubContext
): { findings: StubFinding[]; functionCount: number } {
  const functions = declarations.filter((d) => FUNCTION_KINDS.has(d.kind));
  if (ctx.isTest) {
    return { findings: [], functionCount: functions.length };
  }
  const findings: StubFinding[] = [];
  for (const decl of functions.slice(0, 300)) {
    const start = decl.line - 1;
    const body = extractBody(lines, start, ctx.family);
    if (!body) {
      continue;
    }
    const previous = lines[start - 1]?.trim() ?? '';
    const abstractLike = /^@(?:abc\.)?(?:abstractmethod|overload)\b|^@Override\b.*abstract/i.test(previous);
    const found = classify(decl.name, decl.line, body, ctx, abstractLike);
    if (found) {
      findings.push(found);
    }
  }
  return { findings, functionCount: functions.length };
}

export function describeStubName(name: string): string {
  return humanize(name);
}
