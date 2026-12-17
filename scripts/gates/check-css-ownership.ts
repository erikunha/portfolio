import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { listStylesheets } from '../lib/css-files.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const HERO_OWNER_NAME = /^(?:components-)?hero\.css$/i;
const HERO_SELECTOR = /hero-/;
const KEYFRAMES = /^(-\w+-)?keyframes$/;
const FAILURE_EXIT_CODE = 1;

function insideKeyframes(node: postcss.Rule): boolean {
  let parent: postcss.Node | undefined = node.parent;
  while (parent) {
    if (parent.type === 'atrule' && KEYFRAMES.test((parent as postcss.AtRule).name)) return true;
    parent = parent.parent;
  }
  return false;
}

const violations: string[] = [];
const isOwner = (file: string): boolean => HERO_OWNER_NAME.test(path.basename(file));
const heroRules = (file: string): string[] => {
  const found: string[] = [];
  const root = postcss.parse(readFileSync(path.join(ROOT, file), 'utf-8'));
  root.walkRules((rule) => {
    if (insideKeyframes(rule) || !HERO_SELECTOR.test(rule.selector)) return;
    found.push(rule.selector.replace(/\s+/g, ' '));
  });
  return found;
};
let ownerSeen = false;
for (const file of listStylesheets(ROOT)) {
  const rules = heroRules(file);
  if (rules.length === 0) continue;
  const allowed = isOwner(file) && !ownerSeen;
  if (isOwner(file)) ownerSeen = true;
  if (allowed) continue;
  for (const rule of rules) violations.push(`${file}: ${rule}`);
}

if (violations.length === 0) {
  console.log(
    '✓ css-ownership: 0 violations, every hero selector rule lives in one hero stylesheet',
  );
  process.exit(0);
}

console.error(
  `✗ css-ownership: ${violations.length} violation${violations.length === 1 ? '' : 's'}:`,
);
for (const v of violations) console.error(`  ${v}`);
console.error(
  '  Hero layout and boot rules live in one hero stylesheet only (hero.css). Keyframes may stay in animations.css; a hero selector rule elsewhere splits the cascade across files.',
);
process.exit(FAILURE_EXIT_CODE);
