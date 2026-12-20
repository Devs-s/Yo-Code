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
      const text = part.purpose ? `${part.name}: ${part.purpose}` : part.name;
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
