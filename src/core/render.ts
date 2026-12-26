/**
 * Turns a Description into the text lines of the header comment.
 */
import { Description } from './description';
import { HASH_TAG, MARKER, SummarySource } from './header';
import { wrapText } from './text';

export function renderDescription(desc: Description, width: number, hash: string, source: SummarySource): string[] {
  const out: string[] = [MARKER, ...wrapText(desc.summary, width)];

  if (desc.status) {
    out.push('', 'Status:');
    out.push(...wrapText(desc.status, width, '  '));
  }

  if (desc.stubs.length > 0) {
    out.push('', 'Stubs and placeholders:');
    desc.stubs.forEach((stub) => {
      const where = stub.line ? ` (line ${stub.line})` : '';
      out.push(...wrapText(`${stub.name}${where}: ${stub.problem}`, width, '  - ', '    '));
    });
  }

  if (desc.howItWorks.length > 0) {
    out.push('', 'How it works:');
    desc.howItWorks.forEach((paragraph) => out.push(...wrapText(paragraph, width, '  ')));
  }

  if (desc.keyParts.length > 0) {
    out.push('', 'Key parts:');
    desc.keyParts.forEach((part) => {
      const text = !part.purpose ? part.name : part.purpose.startsWith('(') ? `${part.name} ${part.purpose}` : `${part.name}: ${part.purpose}`;
      out.push(...wrapText(text, width, '  - ', '    '));
    });
  }

  if (desc.needs.length > 0) {
    out.push('', 'Needs to work:');
    desc.needs.forEach((need) => out.push(...wrapText(need, width, '  - ', '    ')));
  }

  if (desc.dependencies.length > 0) {
    out.push('', 'Depends on:');
    out.push(...wrapText(desc.dependencies.join(', '), width, '  '));
  }

  if (desc.notes.length > 0) {
    out.push('', 'Notes:');
    desc.notes.forEach((note) => out.push(...wrapText(note, width, '  - ', '    ')));
  }

  out.push('', `${HASH_TAG} ${hash} (${source})`);
  return out;
}

export interface BudgetResult {
  lines: string[];
  /** True when something had to be cut to respect the line budget. */
  trimmed: boolean;
}

const cut = <T>(items: T[], keep: number): T[] => (items.length > keep ? items.slice(0, keep) : items);

/**
 * Renders the description and, if it is longer than `budget` lines, removes the
 * least valuable detail step by step (notes, dependencies, extra key parts,
 * extra explanation...) so a header never becomes unrealistically large.
 * Stubs and what-is-needed are kept the longest because they matter most.
 */
export function renderWithinBudget(desc: Description, width: number, hash: string, source: SummarySource, budget: number | undefined): BudgetResult {
  let current = desc;
  let lines = renderDescription(current, width, hash, source);
  if (!budget || lines.length <= budget) {
    return { lines, trimmed: false };
  }
  const stubNames = new Set(desc.stubs.map((s) => s.name));
  const partsKeep = (n: number): Description['keyParts'] => {
    const flagged = desc.keyParts.filter((p) => p.purpose.includes('[STUB]') || stubNames.has(p.name));
    const rest = desc.keyParts.filter((p) => !flagged.includes(p));
    return [...flagged, ...rest].slice(0, Math.max(n, flagged.length));
  };
  const steps: Array<(d: Description) => Description> = [
    (d) => ({ ...d, notes: cut(d.notes, 6) }),
    (d) => ({ ...d, dependencies: cut(d.dependencies, 20) }),
    (d) => ({ ...d, keyParts: partsKeep(Math.ceil(desc.keyParts.length * 0.6)) }),
    (d) => ({ ...d, howItWorks: cut(d.howItWorks, 8), needs: cut(d.needs, 25) }),
    (d) => ({ ...d, dependencies: cut(d.dependencies, 10) }),
    (d) => ({ ...d, keyParts: partsKeep(Math.ceil(desc.keyParts.length * 0.3)) }),
    (d) => ({ ...d, howItWorks: cut(d.howItWorks, 4), keyParts: partsKeep(12) }),
    (d) => ({ ...d, dependencies: cut(d.dependencies, 5), keyParts: partsKeep(6), notes: cut(d.notes, 4) }),
    (d) => ({ ...d, howItWorks: cut(d.howItWorks, 2), needs: cut(d.needs, 10), stubs: cut(d.stubs, 40) }),
    (d) => ({ ...d, keyParts: [], needs: cut(d.needs, 6), stubs: cut(d.stubs, 15), notes: cut(d.notes, 2) }),
  ];
  for (const step of steps) {
    current = step(current);
    lines = renderDescription(current, width, hash, source);
    if (lines.length <= budget) {
      break;
    }
  }
  const lost =
    desc.keyParts.length - current.keyParts.length +
    (desc.notes.length - current.notes.length) +
    (desc.dependencies.length - current.dependencies.length) +
    (desc.needs.length - current.needs.length) +
    (desc.howItWorks.length - current.howItWorks.length) +
    (desc.stubs.length - current.stubs.length);
  if (lost > 0) {
    current = { ...current, notes: [...current.notes, 'Some detail was left out to keep this header compact.'] };
    lines = renderDescription(current, width, hash, source);
  }
  return { lines, trimmed: true };
}
