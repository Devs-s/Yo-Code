/**
 * Finds functions that look finished but are not: empty bodies, "not
 * implemented" errors, placeholder comments, and functions that only print a
 * success message or return a fixed value. Also finds placeholder values in
 * configuration files.
 *
 * Works on the text of each function body. Body extraction exists for brace
 * languages, indentation languages (Python, Nim), `end`-delimited languages
 * (Ruby, Lua, Elixir, Julia), ML/Haskell-style equations, Lisp forms, Erlang
 * clauses, SQL routines and assembly procedures.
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

const BRACE_FAMILIES: ReadonlySet<Family> = new Set(['js', 'go', 'rust', 'jvm', 'csharp', 'c', 'swift', 'php', 'shell', 'ps', 'perl', 'html', 'r']);
const END_FAMILIES: ReadonlySet<Family> = new Set(['ruby', 'lua', 'elixir', 'julia']);
const FUNCTION_KINDS = new Set(['function', 'method', 'procedure', 'trigger', 'label']);

const NOT_IMPLEMENTED = new RegExp(
  [
    String.raw`not\s*(?:yet\s*)?implemented`,
    'unimplemented',
    String.raw`NotImplemented\w*`,
    String.raw`\btodo!\s*\(`,
    String.raw`\bTODO\s*\(\s*\)`,
    String.raw`\bfatalError\s*\(\s*["'][^"']*(?:implement|todo)`,
    'UnsupportedOperationException',
    String.raw`\?\?\?`,
    String.raw`\bunreachable!\s*\(`,
    String.raw`\bNYI\b`,
    String.raw`not\s+supported\s+yet`,
    String.raw`coming\s+soon`,
    String.raw`\bundefined\s*;?\s*$`,
    String.raw`\bfailwith\s*\(?\s*["'][^"']*(?:implement|todo|undefined)`,
    String.raw`\bassert\s+false\b`,
    String.raw`Debug\.todo`,
    String.raw`\bnotImplemented\b`,
    String.raw`\berror\s*\(?\s*["'][^"']*not\s*implemented`,
    String.raw`erlang:error\(\s*(?:not_implemented|undef)`,
    String.raw`exit\(\s*not_implemented`,
    String.raw`RAISE\s+EXCEPTION[^;]*not\s*implemented`,
    String.raw`RAISERROR[^;]*not\s*implemented`,
    String.raw`THROW\s+\d+\s*,\s*'[^']*implement`,
    String.raw`\(\s*error\s+["'][^"']*not\s*implemented`,
    String.raw`\(\s*throw\s+'?not-implemented`,
    String.raw`\bpanic\s*\(\s*["'][^"']*(?:implement|todo|unimplemented)`,
  ].join('|'),
  'i'
);
const PLACEHOLDER_COMMENT =
  /\b(stub|placeholder|mock(?:ed)?|dummy|fake|hard-?coded|simulat\w+|temporary|for now|not (?:yet )?(?:implemented|done)|implement (?:me|this|later|here)|todo|fixme|to be implemented|tbd)\b/i;
const INTENTIONAL = /no-?op|nothing to do|intentionally|deliberately|on purpose|not needed|nothing needed|optional|override/i;
const BENIGN_EMPTY = /^(constructor|__init__|init|initialize|dispose|close|deactivate|destroy|teardown|setup|noop|no_op|__del__|__enter__|__exit__|__post_init__)$/i;
const GETTERISH = /^(get|is|has|can|should|to|default|name|id|kind|type|version|count|size|length|label|title|description|value|min|max|supports|matches|equals|hash|as)/i;
const ACTION_VERB =
  /^(send|connect|upload|download|save|write|load|init|initiali[sz]e|start|stop|fetch|run|execute|process|sync|authenticate|login|logout|validate|verify|charge|pay|encrypt|decrypt|train|predict|render|build|compile|parse|open|read|create|delete|remove|update|insert|publish|deploy|install|register|notify|submit|handle|apply|generate|convert|import|export|transfer|calculate|compute|search|query|check)/i;
const SUCCESS_WORD = /\b(ok|okay|success\w*|done|complete\w*|working|works|started|initiali[sz]ed|finished|saved|sent|connected|loaded|ready|running|passed|fine|healthy)\b/i;

const LITERAL =
  String.raw`(?:true|false|True|False|nil|null|None|undefined|-?\d+(?:\.\d+)?|""|''|` +
  '``' +
  String.raw`|"[^"]{0,60}"|'[^']{0,60}'|\{\s*\}|\[\s*\]|\{[^{}]{0,100}\}|Ok\(\s*(?:\(\s*\))?\s*\)|Some\(\s*\)|:ok|\$true|\$false|0|Nothing|Unit)`;
const RETURN_LITERAL = new RegExp(String.raw`^return\s*\(?\s*${LITERAL}\s*\)?\s*;?$`, 'i');
const WRAPPED_LITERAL = new RegExp(String.raw`^(?:return|pure|Just|Right|Ok|Some)\s*\(?\s*${LITERAL}\s*\)?$`, 'i');
const BARE_LITERAL = new RegExp(String.raw`^${LITERAL}\s*;?$`, 'i');
const LOG_LINE = new RegExp(
  String.raw`^(?:console\.(?:log|info|warn)|print|println!?|puts|echo|printf|System\.out\.println|fmt\.Print(?:ln|f)?|Write-(?:Host|Output)|logger?\.\w+|log\.\w+|Console\.WriteLine|NSLog|Debug\.Log|IO\.puts|logging\.\w+|putStrLn|putStr|print_endline|print_string|printfn|io:format|io\.format|Printf\.printf|std::cout|cout\s*<<|cerr\s*<<|std::cerr|print\s|raise\s+notice|dbms_output\.put_line|select\s+')\b|^\(\s*(?:princ|print|format\s+t|display|println|write-line|prn)\b`,
  'i'
);
const SLEEP_LINE = /(?:sleep|setTimeout|delay|wait)\s*\(/i;

const NOTHING_BASE = String.raw`;|pass|discard|\.\.\.|return;?|return\s+None;?|\{|\}|end|nop|:`;
const NOTHING_BY_FAMILY: Partial<Record<Family, string>> = {
  func: String.raw`\(\s*\)|pure\s*\(\s*\)|return\s*\(\s*\)|unit`,
  erlang: 'ok',
  lisp: String.raw`nil|\(\s*\)`,
  elixir: ':ok|nil',
  sql: 'null;?|return null;?|begin|end;?|select 1;?',
  asm: String.raw`ret[nqf]?|nop|leave|int3|ud2|pause|endp|[\w.$@]+\s+endp`,
};
const nothingCache = new Map<Family, RegExp>();
function nothingFor(family: Family): RegExp {
  let re = nothingCache.get(family);
  if (!re) {
    const extra = NOTHING_BY_FAMILY[family];
    re = new RegExp(`^(?:${NOTHING_BASE}${extra ? `|${extra}` : ''})$`, 'i');
    nothingCache.set(family, re);
  }
  return re;
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** Blanks the inside of string literals and drops a trailing line comment, keeping string length. */
function mask(line: string, lineComment: string | null): string {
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

function lineCommentOf(family: Family): string | null {
  switch (family) {
    case 'shell':
    case 'perl':
    case 'ps':
    case 'r':
      return '#';
    case 'erlang':
      return '%';
    case 'lisp':
      return ';';
    case 'sql':
      return '--';
    case 'func':
      return '--';
    default:
      return '//';
  }
}

// ---------------------------------------------------------------------------
// Body extraction
// ---------------------------------------------------------------------------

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
        } else if (
          parens <= 0 &&
          family === 'jvm' &&
          ch === '=' &&
          masked[j + 1] !== '=' &&
          !'=!<>'.includes(masked[j - 1] ?? ' ') &&
          !masked.slice(j + 1).trimStart().startsWith('{')
        ) {
          return [raw.slice(j + 1).trim().replace(/;$/, '')];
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
    if (depth <= 0 && (masked.includes(':') || /=\s*$/.test(masked))) {
      sigEnd = i;
      break;
    }
  }
  const sigMasked = mask(lines[sigEnd], '#').trimEnd();
  let rest = '';
  if (!(sigMasked.endsWith(':') || sigMasked.endsWith('='))) {
    const colon = sigMasked.lastIndexOf(':');
    rest = colon >= 0 ? lines[sigEnd].slice(colon + 1).trim() : '';
  }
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

/** Haskell / Elm equations (after a type signature) and OCaml / F# `let` definitions. */
function funcBody(lines: string[], start: number, name: string): string[] | null {
  const first = lines[start];
  const signatureOnly = (/::/.test(first) || /^[a-z_][\w']*\s*:\s/.test(first)) && !/(?<![=!<>:])=(?![=>])/.test(first.replace(/::|->|=>/g, ''));
  if (signatureOnly) {
    const out: string[] = [];
    let found = false;
    for (let i = start + 1; i < Math.min(lines.length, start + 300); i++) {
      const line = lines[i];
      if (line.trim() === '') {
        if (found) {
          out.push('');
        }
        continue;
      }
      const isEquation = line.startsWith(name) && /^[\s=|]/.test(line.slice(name.length) || ' ');
      if (isEquation) {
        found = true;
        const eq = line.search(/(?<![=!<>])=(?![=>])/);
        out.push(eq >= 0 ? line.slice(eq + 1) : line.slice(name.length));
        continue;
      }
      if (found && indentOf(line) > 0) {
        out.push(line);
        continue;
      }
      if (found) {
        break;
      }
      if (indentOf(line) === 0) {
        break;
      }
    }
    return found ? out : null;
  }
  const eq = first.search(/(?<![=!<>:])=(?![=>])/);
  if (eq < 0) {
    return null;
  }
  const declIndent = indentOf(first);
  const body: string[] = [first.slice(eq + 1)];
  for (let i = start + 1; i < Math.min(lines.length, start + 300); i++) {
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

/** Reads one S-expression starting at or after `pos`; returns [start, end) or null. */
function readForm(text: string, pos: number): [number, number] | null {
  let i = pos;
  for (;;) {
    while (i < text.length && /\s/.test(text[i])) {
      i++;
    }
    if (text[i] === ';') {
      while (i < text.length && text[i] !== '\n') {
        i++;
      }
      continue;
    }
    break;
  }
  if (i >= text.length) {
    return null;
  }
  const begin = i;
  if (text[i] === '"') {
    i++;
    while (i < text.length && text[i] !== '"') {
      i += text[i] === '\\' ? 2 : 1;
    }
    return [begin, Math.min(text.length, i + 1)];
  }
  if ('([{'.includes(text[i])) {
    let depth = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '"') {
        const str = readForm(text, i);
        i = str ? str[1] : text.length;
        continue;
      }
      if (ch === ';') {
        while (i < text.length && text[i] !== '\n') {
          i++;
        }
        continue;
      }
      if ('([{'.includes(ch)) {
        depth++;
      } else if (')]}'.includes(ch)) {
        depth--;
        if (depth === 0) {
          return [begin, i + 1];
        }
      }
      i++;
    }
    return null;
  }
  while (i < text.length && !/[\s()[\]{}]/.test(text[i])) {
    i++;
  }
  return [begin, i];
}

/** (defun name (args) body...) / (define (name args) body...) / (defn name [args] body...) */
function parenBody(lines: string[], start: number): string[] | null {
  const text = lines.slice(start, start + 300).join('\n');
  const open = text.indexOf('(');
  if (open < 0) {
    return null;
  }
  const form = readForm(text, open);
  if (!form) {
    return null;
  }
  const inner = text.slice(form[0] + 1, form[1] - 1);
  const head = readForm(inner, 0);
  const name = head ? readForm(inner, head[1]) : null;
  if (!head || !name) {
    return null;
  }
  let pos = name[1];
  if (inner[name[0]] !== '(') {
    // name is an atom: an optional docstring and the argument list follow
    let next = readForm(inner, pos);
    if (next && inner[next[0]] === '"') {
      const afterDoc = readForm(inner, next[1]);
      if (afterDoc) {
        pos = next[1];
        next = afterDoc;
      }
    }
    if (next && '(['.includes(inner[next[0]])) {
      pos = next[1];
    }
  }
  const body = inner
    .slice(pos)
    .split('\n')
    .map((line) => line.replace(/;.*$/, ''));
  const joined = body.join('\n').trim();
  if (/^"(?:[^"\\]|\\.)*"$/.test(joined)) {
    return []; // only a docstring
  }
  return body;
}

function erlangBody(lines: string[], start: number): string[] | null {
  let text = '';
  for (let i = start; i < Math.min(lines.length, start + 200); i++) {
    const masked = mask(lines[i], '%').trimEnd();
    text += `${masked}\n`;
    if (/\.\s*$/.test(masked)) {
      break;
    }
  }
  const arrow = text.indexOf('->');
  if (arrow < 0) {
    return null;
  }
  return text
    .slice(arrow + 2)
    .trim()
    .replace(/\.\s*$/, '')
    .split('\n');
}

function sqlBody(lines: string[], start: number): string[] | null {
  let text = '';
  for (let i = start; i < Math.min(lines.length, start + 400); i++) {
    text += `${lines[i]}\n`;
    if (/^\s*(?:GO|\/)\s*$/i.test(lines[i + 1] ?? '') || (/(?:\bEND\b|\$\$|\$\w+\$)\s*;?\s*$/i.test(lines[i]) && i > start)) {
      break;
    }
  }
  const dollar = /\$([A-Za-z_]*)\$([\s\S]*?)\$\1\$/.exec(text);
  const inner = dollar ? dollar[2] : (/\bBEGIN\b([\s\S]*)\bEND\b/i.exec(text)?.[1] ?? /\bAS\b([\s\S]*)$/i.exec(text)?.[1]);
  if (inner === undefined) {
    return null;
  }
  return inner.split('\n').map((line) => line.replace(/--.*$/, ''));
}

function asmBody(lines: string[], start: number): string[] {
  const out: string[] = [];
  const after = lines[start].replace(/^\s*[\w.$@]+\s*(?::|\s+proc\b)\s*/i, '');
  if (after.trim()) {
    out.push(after);
  }
  for (let i = start + 1; i < Math.min(lines.length, start + 300); i++) {
    const raw = lines[i];
    if (/^[A-Za-z_.$][\w.$@]*\s*:/.test(raw) || /^\s*[\w.$@]+\s+(?:proc|endp)\b/i.test(raw)) {
      break;
    }
    out.push(raw);
  }
  return out;
}

/** Brace, indentation or `end` delimited: decided from what follows the declaration. */
function autoBody(lines: string[], start: number, family: Family): string[] | null {
  const viaBraces = braceBody(lines, start, family);
  if (viaBraces) {
    return viaBraces;
  }
  const head = mask(lines[start], '//').trimEnd();
  if (/[:=]$/.test(head)) {
    return indentBody(lines, start);
  }
  const declIndent = indentOf(lines[start]);
  for (let i = start + 1; i < Math.min(lines.length, start + 400); i++) {
    if (/^\s*end\b/.test(lines[i]) && indentOf(lines[i]) <= declIndent) {
      return endBody(lines, start);
    }
  }
  return null;
}

function extractBody(lines: string[], start: number, family: Family, name: string): string[] | null {
  if (family === 'py') {
    return indentBody(lines, start);
  }
  if (END_FAMILIES.has(family)) {
    return endBody(lines, start);
  }
  if (BRACE_FAMILIES.has(family)) {
    return braceBody(lines, start, family);
  }
  switch (family) {
    case 'func':
      return funcBody(lines, start, name);
    case 'lisp':
      return parenBody(lines, start);
    case 'erlang':
      return erlangBody(lines, start);
    case 'sql':
      return sqlBody(lines, start);
    case 'asm':
      return asmBody(lines, start);
    case 'generic':
      return autoBody(lines, start, family);
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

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
      if (/\*\/|-->|\*\)|-\}/.test(t)) {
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
  const nothing = nothingFor(ctx.family);
  const meaningful = code.filter((c) => !nothing.test(c));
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
    const isReturn = (c: string): boolean => RETURN_LITERAL.test(c) || WRAPPED_LITERAL.test(c) || BARE_LITERAL.test(c);
    const isSleep = (c: string): boolean => SLEEP_LINE.test(c) && !/=/.test(c.replace(/=>/g, ''));
    if (meaningful.every((c) => isLog(c) || isReturn(c) || isSleep(c))) {
      const logs = meaningful.filter(isLog);
      const returns = meaningful.filter(isReturn);
      const sleeps = meaningful.filter(isSleep);
      const message = firstString(logs);
      const claimsSuccess =
        (message !== null && SUCCESS_WORD.test(message)) || returns.some((r) => SUCCESS_WORD.test(r) || /\b(?:true|True|\$true|Ok|:ok)\b/.test(r));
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
        const literal = returns[0].replace(/^(?:return|pure|Just|Right|Ok|Some)\s*/i, '').replace(/;$/, '').trim();
        return finding('fake', `Returns a fixed value (${literal.slice(0, 40)}) instead of doing the real work${claimsSuccess ? ', so it only appears to succeed' : ''}.`);
      }
    }
  }
  return null;
}

const ASM_SKIP_LABEL = /^(?:\.|@@|\.?L\d|\$)/i;

/** Looks at every function-like declaration and reports the ones that are not really implemented. */
export function detectStubs(
  lines: string[],
  declarations: Declaration[],
  ctx: StubContext
): { findings: StubFinding[]; functionCount: number } {
  let functions = declarations.filter((d) => FUNCTION_KINDS.has(d.kind));
  if (ctx.family === 'asm') {
    functions = functions.filter((d) => d.indent === 0 && !ASM_SKIP_LABEL.test(d.name));
  }
  if (ctx.isTest) {
    return { findings: [], functionCount: functions.length };
  }
  const findings: StubFinding[] = [];
  let counted = 0;
  for (const decl of functions.slice(0, 400)) {
    const start = decl.line - 1;
    const body = extractBody(lines, start, ctx.family, decl.name);
    if (!body) {
      continue;
    }
    if (ctx.family === 'asm' && !body.some((l) => /\bret[nqf]?\b/i.test(l))) {
      continue; // a jump target, not a procedure
    }
    counted++;
    const previous = lines[start - 1]?.trim() ?? '';
    const abstractLike = /^@(?:abc\.)?(?:abstractmethod|overload)\b|^@Override\b.*abstract/i.test(previous);
    const found = classify(decl.name, decl.line, body, ctx, abstractLike);
    if (found) {
      findings.push(found);
    }
  }
  return { findings, functionCount: ctx.family === 'asm' ? counted : functions.length };
}

// ---------------------------------------------------------------------------
// Configuration files
// ---------------------------------------------------------------------------

const PLACEHOLDER_VALUE =
  /^(?:TODO|FIXME|TBD|changeme|change[-_ ]me|replace[-_ ]?me|your[-_ ][\w -]+|<[^>]{1,40}>|x{3,}|insert[-_ ][\w -]+|placeholder|\.\.\.)$/i;

/** Placeholder values in YAML / TOML / INI style files. */
export function detectDataPlaceholders(lines: string[], family: Family): StubFinding[] {
  const out: StubFinding[] = [];
  const re = family === 'yaml' ? /^\s*(?:-\s+)?([A-Za-z_][\w.-]*)\s*:\s*(.+?)\s*$/ : /^\s*([A-Za-z_][\w.-]*)\s*[=:]\s*(.+?)\s*$/;
  for (let i = 0; i < lines.length && out.length < 60; i++) {
    const m = re.exec(lines[i]);
    if (!m) {
      continue;
    }
    const value = m[2].replace(/\s+#.*$/, '').replace(/^["']|["']$/g, '').trim();
    if (PLACEHOLDER_VALUE.test(value)) {
      out.push({ name: m[1], line: i + 1, kind: 'placeholder', problem: `Placeholder value "${value}" must be replaced with a real one.` });
    }
  }
  return out;
}

export function describeStubName(name: string): string {
  return humanize(name);
}
