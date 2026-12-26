/**
 * Builds the prompt sent to a chat model and parses its answer back into a
 * Description. Pure functions, so they are unit-tested without VS Code.
 */
import { Facts } from './analyzer';
import { DETAIL_LIMITS, Description, DetailLevel, emptyDescription, sanitizeDescription } from './description';
import { truncateMiddle } from './text';

const DETAIL_INSTRUCTIONS: Record<DetailLevel, string> = {
  brief: 'SUMMARY: 1-2 sentences. HOW IT WORKS: 1-2 sentences. KEY PARTS: at most 3 items. STUBS: at most 3. NEEDS TO WORK: at most 2. NOTES: only if essential.',
  standard: 'SUMMARY: 2-3 sentences. HOW IT WORKS: 3-5 sentences. KEY PARTS: at most 8 items. STUBS: at most 8. NEEDS TO WORK: at most 6. NOTES: 0-3 short items.',
  comprehensive: 'Be thorough, like a senior engineer documenting the file for a new teammate. SUMMARY: 3-6 sentences. HOW IT WORKS: as long as needed (up to about 15 sentences) covering control flow, data structures, algorithms, error handling, concurrency and side effects. KEY PARTS: every significant function, class and type with its parameters and what it returns (up to 60 items). STUBS: every one. NEEDS TO WORK: every requirement. NOTES: every pitfall, assumption and TODO that matters. Do not pad: never repeat the code, stay factual, and stay well under 1 comment line per 3 lines of code.',
  detailed: 'SUMMARY: 3-4 sentences. HOW IT WORKS: 5-8 sentences covering control flow, data structures and algorithms. KEY PARTS: at most 15 items. STUBS: at most 20. NEEDS TO WORK: at most 10. NOTES: up to 5 items.',
};

function hints(facts: Facts): string {
  const lines: string[] = [];
  if (facts.imports.length) {
    lines.push(`Imports: ${facts.imports.slice(0, 15).join(', ')}`);
  }
  const names = facts.declarations.slice(0, 30).map((d) => `${d.kind} ${d.name}`);
  if (names.length) {
    lines.push(`Declarations: ${names.join('; ')}`);
  }
  if (facts.entryPoint) {
    lines.push(`Entry point: ${facts.entryPoint}`);
  }
  if (facts.role) {
    lines.push(`Probable role (from path): ${facts.role}`);
  }
  if (facts.stubs.length) {
    lines.push(`Possible stubs found by static analysis: ${facts.stubs.slice(0, 15).map((s) => `${s.name} (line ${s.line}, ${s.kind})`).join('; ')}`);
  }
  const r = facts.requirements;
  const needs = [
    r.envVars.length ? `env vars ${r.envVars.join(', ')}` : '',
    r.tools.length ? `programs ${r.tools.join(', ')}` : '',
    r.hosts.length ? `hosts ${r.hosts.join(', ')}` : '',
    r.packages.length ? `packages ${r.packages.join(', ')}` : '',
    r.placeholders.length ? `placeholder values ${r.placeholders.join(', ')}` : '',
  ].filter(Boolean);
  if (needs.length) {
    lines.push(`Detected requirements: ${needs.join('; ')}`);
  }
  lines.push(`Size: ${facts.totalLines} lines`);
  return lines.join('\n');
}

export function buildPrompt(facts: Facts, relPath: string, code: string, maxChars: number, detail: DetailLevel): string {
  return [
    'You write the header comment for a source file so that a developer who has never seen it can understand it quickly.',
    '',
    'Rules:',
    '- Base everything on the code shown. Never guess or invent behaviour, names or dependencies.',
    '- Explain what the file does, how it works, and its most important parts.',
    '- Be honest about completeness. Name every function that is a stub: an empty body, a "not implemented" error, a TODO or placeholder, hard-coded or mock results, or code that only prints/returns a success message ("done", "ok", true) without doing the real work. Say what each one pretends to do.',
    '- List what is needed for the file to really work: the missing implementations, environment variables, API keys or credentials, external programs, network services, packages, config files, and placeholder values to replace.',
    '- Plain text only: no markdown, no code fences, no comment markers, no quotation marks around lines.',
    '- Use exactly this format, with these headings, in this order:',
    '',
    'SUMMARY: <purpose of the file>',
    'STATUS: <complete | partial | stub> - <one sentence on how finished the file is>',
    'STUBS:',
    '- <function name>: <why it is a stub and what it pretends to do>',
    'HOW IT WORKS: <main flow, mechanisms, data structures, algorithms>',
    'KEY PARTS:',
    '- <name>: <one-line description>',
    'NEEDS TO WORK:',
    '- <requirement>',
    'DEPENDS ON: <comma-separated modules, services, files or systems; or none>',
    'NOTES: <side effects, assumptions, pitfalls, TODOs; or none>',
    '',
    'Write "none" under STUBS or NEEDS TO WORK when there is nothing to report.',
    `Length guide: ${DETAIL_INSTRUCTIONS[detail]}`,
    '',
    `File: ${relPath}`,
    `Language: ${facts.languageName}`,
    'Static analysis hints (may be incomplete or wrong; verify against the code):',
    hints(facts),
    '',
    'Code:',
    '<<<',
    truncateMiddle(code, maxChars),
    '>>>',
  ].join('\n');
}

type Section = 'summary' | 'status' | 'stubs' | 'how' | 'parts' | 'needs' | 'deps' | 'notes';

const DECOR = String.raw`(?:[*_#>\s]*)`;
const HEADINGS: Array<[RegExp, Section]> = [
  [new RegExp(`^\\s*${DECOR}SUMMARY(?:[*_\\s]*):[*_\\s]*`, 'i'), 'summary'],
  [new RegExp(`^\\s*${DECOR}STATUS(?:[*_\\s]*):[*_\\s]*`, 'i'), 'status'],
  [new RegExp(`^\\s*${DECOR}(?:STUBS(?:\\s+AND\\s+PLACEHOLDERS)?)(?:[*_\\s]*):[*_\\s]*`, 'i'), 'stubs'],
  [new RegExp(`^\\s*${DECOR}HOW IT WORKS(?:[*_\\s]*):[*_\\s]*`, 'i'), 'how'],
  [new RegExp(`^\\s*${DECOR}KEY PARTS(?:[*_\\s]*):[*_\\s]*`, 'i'), 'parts'],
  [new RegExp(`^\\s*${DECOR}(?:NEEDS TO WORK|REQUIREMENTS)(?:[*_\\s]*):[*_\\s]*`, 'i'), 'needs'],
  [new RegExp(`^\\s*${DECOR}DEPENDS ON(?:[*_\\s]*):[*_\\s]*`, 'i'), 'deps'],
  [new RegExp(`^\\s*${DECOR}NOTES(?:[*_\\s]*):[*_\\s]*`, 'i'), 'notes'],
];

const NONE = /^(?:none|n\/a|nothing|-+|no notes?|no stubs?(?: found)?|not applicable)\.?$/i;
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

function splitPart(text: string): { name: string; purpose: string } {
  const cleaned = text.replace(/`/g, '').trim();
  const match = /^(.{1,60}?)\s*(?::|\s[-–—]\s)\s*(.+)$/.exec(cleaned);
  return match ? { name: match[1].trim(), purpose: match[2].trim() } : { name: cleaned, purpose: '' };
}

/** Parses the model's answer. Returns null when it does not follow the format. */
export function parseModelResponse(raw: string, detail: DetailLevel): Description | null {
  const text = raw.replace(/```[a-z]*\n?/gi, '').replace(/\r/g, '');
  const buckets: Record<Section, string[]> = { summary: [], status: [], stubs: [], how: [], parts: [], needs: [], deps: [], notes: [] };
  let current: Section | null = null;

  for (const line of text.split('\n')) {
    const heading = HEADINGS.find(([re]) => re.test(line));
    if (heading) {
      current = heading[1];
      const rest = line.replace(heading[0], '').trim();
      if (rest) {
        buckets[current].push(rest);
      }
      continue;
    }
    if (current && line.trim()) {
      buckets[current].push(line.trim());
    }
  }

  const summary = buckets.summary.join(' ').trim();
  if (summary.length < 15) {
    return null;
  }

  const limits = DETAIL_LIMITS[detail];
  const bullets = (lines: string[]): string[] => {
    const items: string[] = [];
    for (const line of lines) {
      if (BULLET.test(line) || items.length === 0) {
        items.push(line.replace(BULLET, '').trim());
      } else {
        items[items.length - 1] += ` ${line}`;
      }
    }
    return items.filter((item) => item && !NONE.test(item));
  };

  const stubItems = bullets(buckets.stubs).map(splitPart).map((s) => ({ name: s.name, problem: s.purpose || 'Looks like a stub or placeholder.' }));
  const statusText = buckets.status.join(' ').replace(/^(complete|partial|stub)\b\s*[-–—:]?\s*/i, (_m, word: string) => `${word[0].toUpperCase()}${word.slice(1).toLowerCase()}: `).trim();
  const status = /^complete\b/i.test(statusText) && stubItems.length === 0 ? '' : statusText;

  const description: Description = {
    ...emptyDescription(summary),
    status: NONE.test(status) ? '' : status,
    stubs: stubItems,
    howItWorks: buckets.how.length ? [buckets.how.join(' ').replace(BULLET, '').trim()].filter((p) => p && !NONE.test(p)) : [],
    keyParts: bullets(buckets.parts).map(splitPart).slice(0, limits.parts),
    needs: bullets(buckets.needs),
    dependencies: buckets.deps
      .join(', ')
      .split(/\s*[,;]\s*/)
      .map((d) => d.replace(BULLET, '').trim())
      .filter((d) => d && !NONE.test(d)),
    notes: bullets(buckets.notes).slice(0, limits.notes),
  };
  return sanitizeDescription(description, detail);
}
