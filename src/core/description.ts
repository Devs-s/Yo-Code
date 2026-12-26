/**
 * The structured description that ends up in the header, plus the offline
 * generator that builds one from static-analysis facts.
 */
import { Declaration, Facts } from './analyzer';
import { Family } from './languages';
import { capitalize, cleanText, ensureSentence, humanize, joinList, pluralize, unique } from './text';

export type DetailLevel = 'brief' | 'standard' | 'detailed' | 'comprehensive';

export interface KeyPart {
  name: string;
  purpose: string;
}

/** A function that looks finished but is not (empty, not implemented, placeholder or fake success). */
export interface DescribedStub {
  name: string;
  line?: number;
  problem: string;
}

export interface Description {
  /** What the file is for (1-3 sentences). */
  summary: string;
  /** Implementation status, for example "Partially implemented: 2 of 5 functions are stubs". Empty when nothing to flag. */
  status: string;
  /** Stubs, placeholders and fake successes. */
  stubs: DescribedStub[];
  /** How it works: flow, mechanisms, data structures. */
  howItWorks: string[];
  keyParts: KeyPart[];
  /** What the file needs to really work (implementations, env vars, tools, services...). */
  needs: string[];
  dependencies: string[];
  notes: string[];
}

export interface DetailLimits {
  parts: number;
  deps: number;
  howSentences: number;
  notes: number;
  stubs: number;
  needs: number;
}

export const DETAIL_LIMITS: Record<DetailLevel, DetailLimits> = {
  brief: { parts: 3, deps: 5, howSentences: 2, notes: 1, stubs: 3, needs: 2 },
  standard: { parts: 8, deps: 10, howSentences: 4, notes: 3, stubs: 8, needs: 6 },
  detailed: { parts: 15, deps: 16, howSentences: 7, notes: 5, stubs: 20, needs: 10 },
  // No fixed section sizes in practice: the header line budget (see render.ts) keeps it realistic.
  comprehensive: { parts: 400, deps: 80, howSentences: 40, notes: 60, stubs: 300, needs: 80 },
};

const DATA_FAMILIES: ReadonlySet<Family> = new Set(['yaml', 'ini']);

const SIGNAL_PHRASES: Record<string, string> = {
  async: 'runs asynchronous or concurrent work',
  network: 'talks to the network',
  files: 'reads or writes files',
  process: 'starts external processes',
  database: 'works with a database',
  env: 'reads environment variables',
  cli: 'reads command-line arguments',
  threads: 'uses threads or locks',
  ui: 'builds user-interface elements',
  web: 'serves or routes web requests',
  crypto: 'performs cryptographic operations',
  memory: 'manages memory manually',
  gpu: 'targets the GPU or graphics APIs',
  vscode: 'uses the VS Code extension API',
  logging: 'writes log output',
};

export function emptyDescription(summary: string): Description {
  return { summary, status: '', stubs: [], howItWorks: [], keyParts: [], needs: [], dependencies: [], notes: [] };
}

function kindNoun(facts: Facts): string {
  switch (facts.family) {
    case 'yaml':
    case 'ini':
      return 'configuration file';
    case 'css':
      return 'stylesheet';
    case 'html':
      return 'markup file';
    case 'sql':
      return 'SQL script';
    case 'docker':
      return 'container build file';
    case 'make':
      return 'build script';
    case 'shell':
    case 'ps':
      return 'script';
    case 'asm':
      return 'assembly source file';
    case 'tex':
      return 'document source';
    default:
      return 'source file';
  }
}

function countKinds(decls: Declaration[]): string {
  const counts = new Map<string, number>();
  for (const decl of decls) {
    counts.set(decl.kind, (counts.get(decl.kind) ?? 0) + 1);
  }
  const parts = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([kind, count]) => pluralize(count, kind, kind.endsWith('s') || kind.endsWith('x') ? `${kind}es` : `${kind}s`));
  return joinList(parts);
}

/** Top-level declarations first, then nested ones, preserving file order inside each group. */
function pickParts(decls: Declaration[], limit: number): Declaration[] {
  const seen = new Set<string>();
  const unique_ = decls.filter((d) => {
    const key = `${d.kind}:${d.name}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  const minIndent = unique_.reduce((min, d) => Math.min(min, d.indent), Number.MAX_SAFE_INTEGER);
  const top = unique_.filter((d) => d.indent === minIndent);
  const rest = unique_.filter((d) => d.indent !== minIndent);
  return [...top, ...rest].slice(0, limit);
}

function describePart(decl: Declaration, stubNames: ReadonlySet<string>): KeyPart {
  const words = humanize(decl.name);
  const flag = stubNames.has(decl.name) ? ' [STUB]' : '';
  // A single word that merely repeats the name ("Id" for Id) says nothing, so it is left out.
  const repeatsName = !words || (!words.includes(' ') && words === decl.name.toLowerCase());
  const what = decl.doc ?? (repeatsName ? '' : capitalize(words));
  const where = `${decl.kind}, line ${decl.line}`;
  const text = what ? `${what.replace(/[.]$/, '')}. (${where})` : `(${where})`;
  return { name: decl.signature ?? decl.name, purpose: `${text}${flag}` };
}

function buildStatus(facts: Facts): string {
  const n = facts.stubs.length;
  const total = facts.functionCount;
  if (n > 0 && total === 0) {
    return `Contains ${pluralize(n, 'placeholder value')} that must be replaced.`;
  }
  if (n > 0) {
    if (total > 0 && n >= total) {
      return `Stub only: none of the ${pluralize(total, 'function')} really works yet.`;
    }
    if (total > 0 && n * 2 >= total) {
      return `Mostly unfinished: ${n} of ${pluralize(total, 'function')} ${n === 1 ? 'is a stub or placeholder' : 'are stubs or placeholders'}.`;
    }
    return `Partially implemented: ${n} of ${pluralize(total, 'function')} ${n === 1 ? 'is a stub or placeholder' : 'are stubs or placeholders'}.`;
  }
  const r = facts.requirements;
  if (r.mockNames.length > 0 || r.placeholders.length > 0) {
    return 'Mostly working, but it still contains mock or placeholder values that must be replaced.';
  }
  return '';
}

function buildNeeds(facts: Facts, limit: number): string[] {
  const r = facts.requirements;
  const needs: string[] = [];
  if (facts.stubs.length > 0) {
    const names = unique(facts.stubs.map((s) => s.name)).slice(0, 8);
    needs.push(
      facts.functionCount === 0
        ? `Real values for: ${names.join(', ')}.`
        : `Real implementations of: ${names.join(', ')} (currently stubs).`
    );
  }
  if (r.envVars.length > 0) {
    needs.push(`Environment variables: ${r.envVars.join(', ')}.`);
  }
  if (r.credentials.length > 0) {
    needs.push(`Credentials or secrets (${r.credentials.join(', ')}) supplied by the user.`);
  }
  if (r.tools.length > 0) {
    needs.push(`Programs available on PATH: ${r.tools.join(', ')}.`);
  }
  if (r.hosts.length > 0) {
    needs.push(`Network access to: ${r.hosts.join(', ')}.`);
  }
  if (r.packages.length > 0) {
    needs.push(`Installed packages: ${r.packages.join(', ')}.`);
  }
  if (r.configFiles.length > 0) {
    needs.push(`Config or data files present: ${r.configFiles.join(', ')}.`);
  }
  if (r.ports.length > 0) {
    needs.push(`A free network port: ${r.ports.join(', ')}.`);
  }
  if (r.placeholders.length > 0) {
    needs.push(`Placeholder values replaced with real ones: ${r.placeholders.map((p) => `"${p}"`).join(', ')}.`);
  }
  if (r.mockNames.length > 0) {
    needs.push(`Real data in place of mock values: ${r.mockNames.join(', ')}.`);
  }
  return needs.slice(0, limit);
}

/** Builds a description from static analysis only (no AI). */
export function describeStatically(facts: Facts, detail: DetailLevel): Description {
  const limits = DETAIL_LIMITS[detail];
  const noun = kindNoun(facts);
  const parts = pickParts(facts.declarations, limits.parts);
  const isData = DATA_FAMILIES.has(facts.family);
  const stubNames = new Set(facts.stubs.map((s) => s.name));

  // ---- summary ----
  const sentences: string[] = [];
  if (facts.leadingDoc) {
    sentences.push(ensureSentence(facts.leadingDoc));
  }
  let lead = `This ${facts.languageName} ${noun}`;
  if (facts.role) {
    lead += ` serves as ${facts.role}`;
  }
  const joiner = facts.role ? ' and' : '';
  if (facts.declarations.length > 0) {
    const names = unique(parts.filter((p) => !['namespace', 'impl', 'macro', 'module'].includes(p.kind)).slice(0, 3).map((p) => p.name));
    if (isData) {
      lead += `${joiner} defines ${pluralize(facts.declarations.length, 'entry', 'entries')}`;
    } else {
      lead += `${joiner} defines ${countKinds(facts.declarations)}`;
    }
    lead += names.length ? `, including ${joinList(names)}` : '';
  } else {
    lead += `${joiner} contains ${pluralize(facts.codeLines, 'line')} of code`;
  }
  sentences.push(ensureSentence(lead));

  // ---- how it works ----
  const how: string[] = [];
  if (facts.entryPoint) {
    how.push(`It has an entry point (${facts.entryPoint}), so it can be run directly.`);
  }
  if (facts.testCount > 0) {
    how.push(`It contains ${pluralize(facts.testCount, 'test case')}.`);
  }
  if (facts.imports.length > 0) {
    how.push(`It builds on ${pluralize(facts.imports.length, 'imported module')}, notably ${joinList(facts.imports.slice(0, 3))}.`);
  }
  const behaviours = facts.signals.map((s) => SIGNAL_PHRASES[s]).filter(Boolean);
  if (behaviours.length > 0) {
    how.push(`At runtime it ${joinList(behaviours.slice(0, 6))}.`);
  }
  if (facts.errorHandling.tries > 0 || facts.errorHandling.throws > 0) {
    const bits: string[] = [];
    if (facts.errorHandling.tries > 0) {
      bits.push(`handles errors in ${pluralize(facts.errorHandling.tries, 'place')}`);
    }
    if (facts.errorHandling.throws > 0) {
      bits.push(`raises errors in ${pluralize(facts.errorHandling.throws, 'place')}`);
    }
    how.push(`It ${joinList(bits)}.`);
  }
  if (facts.longestFunctions.length > 0) {
    const big = facts.longestFunctions.slice(0, 3).map((f) => `${f.name} (about ${f.lines} lines)`);
    how.push(`The largest functions are ${joinList(big)}.`);
  }
  const commentShare = facts.totalLines > 0 ? Math.round((facts.commentLines / facts.totalLines) * 100) : 0;
  how.push(
    `The file is ${pluralize(facts.totalLines, 'line')} long (${pluralize(facts.codeLines, 'line')} of code, ${commentShare}% comments).`
  );

  // ---- notes ----
  const notes: string[] = [];
  const todoLimit = detail === 'comprehensive' ? 25 : 3;
  facts.todos.slice(0, todoLimit).forEach((todo) => {
    notes.push(`${todo.tag} (line ${todo.line})${todo.text ? `: ${todo.text}` : ''}`);
  });
  if (facts.todos.length > todoLimit) {
    notes.push(`${facts.todos.length - todoLimit} more TODO/FIXME markers are not listed.`);
  }
  if (facts.requirements.mockNames.length > 0) {
    notes.push(`Uses mock or fake data: ${facts.requirements.mockNames.join(', ')}.`);
  }
  if (facts.declarations.length > parts.length) {
    notes.push(`${facts.declarations.length - parts.length} more declarations are not listed here.`);
  }

  return {
    summary: sentences.join(' '),
    status: buildStatus(facts),
    stubs: facts.stubs.slice(0, limits.stubs).map((s) => ({ name: s.name, line: s.line, problem: s.problem })),
    howItWorks: how.slice(0, limits.howSentences),
    keyParts: parts.map((p) => describePart(p, stubNames)),
    needs: buildNeeds(facts, limits.needs),
    dependencies: detail === 'brief' ? [] : facts.imports.slice(0, limits.deps),
    notes: notes.slice(0, limits.notes),
  };
}

/**
 * Adds what static analysis found (stubs, requirements) to an AI-written
 * description when the model missed it. The model's wording wins; we only
 * add things it did not mention.
 */
export function mergeStaticFindings(ai: Description, fromStatic: Description, detail: DetailLevel): Description {
  const limits = DETAIL_LIMITS[detail];
  const mentioned = new Set(ai.stubs.map((s) => s.name.toLowerCase()));
  const stubs = [...ai.stubs, ...fromStatic.stubs.filter((s) => !mentioned.has(s.name.toLowerCase()))].slice(0, limits.stubs);

  const needKey = (need: string): string => need.split(':')[0].toLowerCase().slice(0, 14);
  const have = ai.needs.map((n) => n.toLowerCase());
  const needs = [...ai.needs, ...fromStatic.needs.filter((n) => !have.some((h) => h.includes(needKey(n))))].slice(0, limits.needs);

  const status = ai.stubs.length === 0 && stubs.length > 0 ? fromStatic.status : ai.status || fromStatic.status;
  return { ...ai, stubs, needs, status };
}

/** Normalises text coming from a model so it cannot break the header or fake the markers. */
export function sanitizeDescription(desc: Description, detail: DetailLevel): Description {
  const limits = DETAIL_LIMITS[detail];
  const scale = detail === 'comprehensive' ? 3 : 1;
  const clean = (text: string, base: number): string => {
    const max = base * scale;
    const value = cleanText(text.replace(/@file-summary|@summary-hash:?/gi, 'summary header'));
    return value.length > max ? `${value.slice(0, max - 1).trimEnd()}...` : value;
  };
  return {
    summary: clean(desc.summary, 700),
    status: clean(desc.status, 300),
    stubs: desc.stubs
      .map((s) => ({ name: clean(s.name, 60), line: s.line, problem: clean(s.problem, 240) }))
      .filter((s) => s.name)
      .slice(0, limits.stubs),
    howItWorks: desc.howItWorks.map((p) => clean(p, 900)).filter(Boolean).slice(0, Math.max(6, limits.howSentences)),
    keyParts: desc.keyParts
      .map((p) => ({ name: clean(p.name, 80), purpose: clean(p.purpose, 200) }))
      .filter((p) => p.name)
      .slice(0, limits.parts),
    needs: desc.needs.map((n) => clean(n, 260)).filter(Boolean).slice(0, limits.needs),
    dependencies: desc.dependencies.map((d) => clean(d, 60)).filter(Boolean).slice(0, limits.deps),
    notes: desc.notes.map((n) => clean(n, 400)).filter(Boolean).slice(0, limits.notes),
  };
}
