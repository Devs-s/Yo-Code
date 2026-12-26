/**
 * Comment syntaxes. Every style knows how to render a list of text lines as a
 * (multi-line) comment and which character sequences must never appear inside
 * it (for example "*\/" inside a C block comment).
 */

type Forbid = ReadonlyArray<readonly [RegExp, string]>;

interface StyleBase {
  readonly id: string;
  /** Replacements applied to text so it can never open or close the comment early. */
  readonly forbid: Forbid;
}

export interface LineStyle extends StyleBase {
  readonly kind: 'line';
  /** Prefix of every line, for example "// ". */
  readonly prefix: string;
}

export interface BlockStyle extends StyleBase {
  readonly kind: 'block';
  readonly open: string;
  /** Prefix of every content line, for example " * ". */
  readonly linePrefix: string;
  /** The closing line (for C: a space, a star and a slash). */
  readonly close: string;
}

export type CommentStyle = LineStyle | BlockStyle;

const NONE: Forbid = [];

const line = (id: string, prefix: string, forbid: Forbid = NONE): LineStyle => ({ kind: 'line', id, prefix, forbid });
const block = (id: string, open: string, linePrefix: string, close: string, forbid: Forbid = NONE): BlockStyle => ({
  kind: 'block',
  id,
  open,
  linePrefix,
  close,
  forbid,
});

export const STYLES = {
  slash: line('slash', '// '),
  hash: line('hash', '# '),
  dashes: line('dashes', '-- '),
  semi: line('semi', '; '),
  semi2: line('semi2', ';; '),
  percent: line('percent', '% '),
  percent2: line('percent2', '%% '),
  bang: line('bang', '! '),
  apos: line('apos', "' "),
  rem: line('rem', 'REM ', [
    [/%/g, ' percent'],
    [/[\^&|<>]/g, ' '],
  ]),
  dquote: line('dquote', '" '),
  bslash: line('bslash', '\\ '),
  haml: line('haml', '-# '),
  star: line('star', '* '),
  apl: line('apl', '⍝ '),
  lol: line('lol', 'BTW '),
  nb: line('nb', 'NB. '),
  dnl: line('dnl', 'dnl '),
  pug: line('pug', '//- '),
  c: block('c', '/*', ' * ', ' */', [
    [/\*\//g, '* /'],
    [/\/\*/g, '/ *'],
  ]),
  html: block('html', '<!--', '  ', '-->', [[/-(?=-)/g, '- ']]),
  paren: block('paren', '(*', ' * ', ' *)', [
    [/\(\*/g, '( *'],
    [/\*\)/g, '* )'],
  ]),
  jinja: block('jinja', '{#', '  ', '#}', [
    [/#\}/g, '# }'],
    [/\{#/g, '{ #'],
  ]),
  erb: block('erb', '<%#', '  ', '%>', [
    [/%>/g, '% >'],
    [/<%/g, '< %'],
  ]),
  hbs: block('hbs', '{{!--', '  ', '--}}', [[/--\}\}/g, '-- }}']]),
  razor: block('razor', '@*', ' * ', ' *@', [
    [/\*@/g, '* @'],
    [/@\*/g, '@ *'],
  ]),
  jsp: block('jsp', '<%--', '  ', '--%>', [[/--%>/g, '-- %>']]),
  liquid: block('liquid', '{% comment %}', '  ', '{% endcomment %}', [[/\{%/g, '{ %']]),
  blade: block('blade', '{{--', '  ', '--}}', [[/--\}\}/g, '-- }}']]),
} as const;

export type StyleKey = keyof typeof STYLES;

/** Number of characters every rendered content line starts with. */
export function prefixLength(style: CommentStyle): number {
  return style.kind === 'line' ? style.prefix.length : style.linePrefix.length;
}

/** The trimmed token that identifies a comment line of a line style. */
export function lineToken(style: LineStyle): string {
  return style.prefix.trim();
}

/** Makes one line of text safe to place inside the comment. */
export function sanitizeForStyle(style: CommentStyle, text: string): string {
  let out = text;
  for (const [pattern, replacement] of style.forbid) {
    out = out.replace(pattern, replacement);
  }
  // A trailing backslash would continue the comment onto the next line in C, Make and friends.
  return out.replace(/\\+$/, '').trimEnd();
}

/** Renders the lines as a comment. Empty strings become empty comment lines. */
export function renderComment(style: CommentStyle, lines: readonly string[], eol: string): string {
  const safe = lines.map((text) => sanitizeForStyle(style, text));
  if (style.kind === 'line') {
    return safe.map((text) => (text ? style.prefix + text : style.prefix.trimEnd())).join(eol);
  }
  const body = safe.map((text) => (text ? style.linePrefix + text : style.linePrefix.trimEnd()));
  return [style.open, ...body, style.close].join(eol);
}

/** Escapes a delimiter inside text by inserting a space after its first character. */
function spaced(token: string): RegExp {
  return new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
}

/**
 * Builds a style from a user-supplied comment syntax: a line prefix such as
 * "//" or "#", or a block "open close" pair such as "/* *\/" or "<!-- -->".
 * Returns null when the text is not a safe, recognisable comment syntax.
 */
export function parseCustomComment(syntax: string): CommentStyle | null {
  const text = syntax.trim();
  if (!text || text.length > 24 || /[\r\n]/.test(text)) {
    return null;
  }
  const parts = text.split(/\s+/);
  const token = /^[^\sA-Za-z0-9_]{1,8}$|^(?:REM|BTW|NB\.|dnl)$/;
  if (parts.length === 1) {
    return token.test(parts[0]) ? line(`custom:${parts[0]}`, `${parts[0]} `) : null;
  }
  if (parts.length === 2 && token.test(parts[0]) && token.test(parts[1]) && parts[0] !== parts[1]) {
    const [open, close] = parts;
    const forbid: Forbid = [
      [spaced(close), `${close[0]} ${close.slice(1)}`.trimEnd()],
      [spaced(open), `${open[0]} ${open.slice(1)}`.trimEnd()],
    ];
    const star = open === '/*';
    return block(`custom:${open} ${close}`, open, star ? ' * ' : '  ', star ? ` ${close}` : close, forbid);
  }
  return null;
}
