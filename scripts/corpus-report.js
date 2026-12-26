// Prints how well the "Tests/not to change/Coding Languages" corpus is covered.
// Usage: npm run test:corpus
const fs = require('node:fs');
const path = require('node:path');
const { prepare } = require('../out/core/plan');
const { decodeBuffer } = require('../out/core/encoding');

const root = path.join(__dirname, '..', 'Tests', 'not to change', 'Coding Languages');
if (!fs.existsSync(root)) {
  console.error(`Corpus not found: ${root}`);
  process.exit(1);
}
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const reasons = {};
const unsupported = {};
let ready = 0;
const files = walk(root);
for (const file of files) {
  const decoded = decodeBuffer(fs.readFileSync(file));
  if ('skip' in decoded) {
    reasons.binary = (reasons.binary ?? 0) + 1;
    continue;
  }
  const p = prepare(decoded.text, file, undefined, { maxChars: 512 * 1024, excludeLanguages: ['markdown'], upgradeStatic: false });
  if (p.kind === 'ready') {
    ready++;
  } else {
    reasons[p.reason] = (reasons[p.reason] ?? 0) + 1;
    if (p.reason === 'unsupported') {
      const ext = path.extname(file).toLowerCase() || '(no extension)';
      unsupported[ext] = (unsupported[ext] ?? 0) + 1;
    }
  }
}
console.log(`${files.length} files: ${ready} supported (${Math.round((ready / files.length) * 100)}%)`);
console.log('Skipped by reason:', reasons);
console.log('Unsupported extensions (top 40):');
Object.entries(unsupported).sort((a, b) => b[1] - a[1]).slice(0, 40).forEach(([e, n]) => console.log(`  ${e}: ${n}`));
