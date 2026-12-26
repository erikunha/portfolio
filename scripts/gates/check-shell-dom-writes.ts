import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles } from '../lib/walk.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const SHELL_DIR = 'features/ask/ui/InteractiveShell';
const SOURCE_FILE = /\.(ts|tsx)$/;
const TEST_FILE = /\.(test|e2e)\.(ts|tsx)$/;
const FAILURE_EXIT_CODE = 1;

const TYPEWRITERS: ReadonlySet<string> = new Set([
  `${SHELL_DIR}/AnimatedPlaceholder.client.tsx`,
  `${SHELL_DIR}/TypedAnswerLine.client.tsx`,
]);

type WritePattern = readonly [string, RegExp];

const HTML_WRITE_PATTERNS: ReadonlyArray<WritePattern> = [
  ['insertAdjacentHTML', /\.\s*insertAdjacentHTML\s*\(/],
  ['innerHTML assignment', /\.\s*innerHTML\s*(?:[-+*/%|&^]|\|\||&&|\?\?)?=(?!=)/],
  ['outerHTML assignment', /\.\s*outerHTML\s*(?:[-+*/%|&^]|\|\||&&|\?\?)?=(?!=)/],
  ['setHTMLUnsafe', /\.\s*setHTMLUnsafe\s*\(/],
];

const TEXT_WRITE_PATTERNS: ReadonlyArray<WritePattern> = [
  ['document.createElement', /\bdocument\s*\.\s*createElement\b/],
  ['appendChild', /\.\s*appendChild\s*\(/],
  ['insertBefore', /\.\s*insertBefore\s*\(/],
  ['replaceChildren', /\.\s*replaceChildren\s*\(/],
  ['replaceWith', /\.\s*replaceWith\s*\(/],
  ['appendData', /\.\s*appendData\s*\(/],
  ['textContent assignment', /\.\s*textContent\s*(?:[-+*/%|&^]|\|\||&&|\?\?)?=(?!=)/],
  ['nodeValue assignment', /\.\s*nodeValue\s*(?:[-+*/%|&^]|\|\||&&|\?\?)?=(?!=)/],
];

const violations: string[] = [];
const shellRoot = path.join(ROOT, SHELL_DIR);
for (const file of listFiles(shellRoot, { include: SOURCE_FILE })) {
  if (TEST_FILE.test(file)) continue;
  const rel = `${SHELL_DIR}/${file.replace(/\\/g, '/')}`;
  const patterns = TYPEWRITERS.has(rel)
    ? HTML_WRITE_PATTERNS
    : [...HTML_WRITE_PATTERNS, ...TEXT_WRITE_PATTERNS];
  const lines = readFileSync(path.join(shellRoot, file), 'utf-8').split('\n');
  lines.forEach((line, index) => {
    for (const [name, pattern] of patterns) {
      if (pattern.test(line)) violations.push(`${rel}:${index + 1}: ${name}`);
    }
  });
}

if (violations.length === 0) {
  console.log(
    '✓ shell-dom-writes: 0 violations, the shell renders through React and only its typewriters write text',
  );
  process.exit(0);
}

console.error(
  `✗ shell-dom-writes: ${violations.length} violation${violations.length === 1 ? '' : 's'}:`,
);
for (const v of violations) console.error(`  ${v}`);
console.error(
  `  ${SHELL_DIR} renders through React state; imperative DOM writes bypass the streamed-answer render path.`,
);
process.exit(FAILURE_EXIT_CODE);
