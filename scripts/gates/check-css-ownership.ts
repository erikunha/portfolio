import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { listStylesheets } from '../lib/css-files.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const HERO_OWNER_NAME = /^(?:components-)?hero\.css$/i;
const HERO_SELECTOR = /hero-/;
const KEYFRAMES = /^(-\w+-)?keyframes$/;
const MOTION_VARIANT = /^(reveal-)?motion-(on|off)$/;
const FORCED_COLORS = /forced-colors/;
const TOKEN_SELECTOR = ':root';
const FAILURE_EXIT_CODE = 1;

function insideKeyframes(node: postcss.Rule): boolean {
  let parent: postcss.Node | undefined = node.parent;
  while (parent) {
    if (parent.type === 'atrule' && KEYFRAMES.test((parent as postcss.AtRule).name)) return true;
    parent = parent.parent;
  }
  return false;
}

type Occurrence = { file: string; line: number; grouped: boolean };

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim();

const nest = (parents: string[], rule: postcss.Rule): string[] =>
  rule.selectors.map(collapse).flatMap((child) => {
    if (parents.length === 0) return [child];
    return parents.map((parent) =>
      child.includes('&') ? child.replaceAll('&', parent) : `${parent} ${child}`,
    );
  });

function chainOf(block: postcss.Container): (postcss.Rule | postcss.AtRule)[] {
  const chain: (postcss.Rule | postcss.AtRule)[] = [];
  let node: postcss.Node | undefined = block;
  while (node && node.type !== 'root') {
    chain.unshift(node as postcss.Rule | postcss.AtRule);
    node = node.parent;
  }
  return chain;
}

const neverOwns = ({ name, params }: postcss.AtRule): boolean =>
  KEYFRAMES.test(name) ||
  (name === 'variant' && MOTION_VARIANT.test(params)) ||
  (name === 'media' && FORCED_COLORS.test(params));

function scopeOf(block: postcss.Container): { context: string; selectors: string[] } | null {
  const chain = chainOf(block);
  const atRules = chain.filter((step): step is postcss.AtRule => step.type === 'atrule');
  if (atRules.some(neverOwns)) return null;
  const context = atRules
    .filter(({ name }) => name !== 'layer')
    .map(({ name, params }) => `@${name} ${collapse(params)}`);
  const selectors = chain
    .filter((step): step is postcss.Rule => step.type === 'rule')
    .reduce<string[]>(nest, []);
  return { context: context.join(' '), selectors };
}

const declaresStyle = (block: postcss.Container): boolean =>
  block.nodes?.some(
    (child) => child.type === 'decl' || (child.type === 'atrule' && child.name === 'apply'),
  ) ?? false;

function occurrencesIn(file: string): { key: string; occurrence: Occurrence }[] {
  const found: { key: string; occurrence: Occurrence }[] = [];
  const root = postcss.parse(readFileSync(path.join(ROOT, file), 'utf-8'));
  root.walk((node) => {
    if ((node.type !== 'rule' && node.type !== 'atrule') || !declaresStyle(node)) return;
    const scope = scopeOf(node);
    if (!scope) return;
    const line = node.source?.start?.line ?? 0;
    const grouped = scope.selectors.length > 1;
    for (const selector of scope.selectors.filter((name) => name !== TOKEN_SELECTOR)) {
      const key = scope.context ? `${scope.context} ${selector}` : selector;
      found.push({ key, occurrence: { file, line, grouped } });
    }
  });
  return found;
}

function hasOneOwner(occurrences: Occurrence[]): boolean {
  const alone = occurrences.filter((entry) => !entry.grouped);
  return new Set(occurrences.map((entry) => entry.file)).size === 1 && alone.length <= 1;
}

function secondOwners(files: string[]): string[] {
  const seen = new Map<string, Occurrence[]>();
  for (const { key, occurrence } of files.flatMap(occurrencesIn)) {
    seen.set(key, [...(seen.get(key) ?? []), occurrence]);
  }
  return [...seen]
    .filter(([, occurrences]) => !hasOneOwner(occurrences))
    .map(([key, found]) => `${key} (${found.map((o) => `${o.file}:${o.line}`).join(', ')})`);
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
const stylesheets = listStylesheets(ROOT);
for (const file of stylesheets) {
  const rules = heroRules(file);
  if (rules.length === 0) continue;
  const allowed = isOwner(file) && !ownerSeen;
  if (isOwner(file)) ownerSeen = true;
  if (allowed) continue;
  for (const rule of rules) violations.push(`${file}: ${rule}`);
}

const duplicates = secondOwners(stylesheets);

if (violations.length === 0 && duplicates.length === 0) {
  console.log(
    '✓ css-ownership: 0 violations, every hero selector rule lives in one hero stylesheet and no selector has a second owner',
  );
  process.exit(0);
}

const report = (lines: string[], label: string, advice: string): void => {
  if (lines.length === 0) return;
  console.error(`✗ css-ownership: ${lines.length} ${label}:`);
  for (const line of lines) console.error(`  ${line}`);
  console.error(`  ${advice}`);
};
report(
  violations,
  `violation${violations.length === 1 ? '' : 's'}`,
  'Hero layout and boot rules live in one hero stylesheet only (hero.css). Keyframes may stay in animations.css; a hero selector rule elsewhere splits the cascade across files.',
);
report(
  duplicates,
  `double-declared selector${duplicates.length === 1 ? '' : 's'}`,
  'Give each selector one owning stylesheet: merge the declarations, or follow a grouped base rule with its refinement in the same file.',
);
process.exit(FAILURE_EXIT_CODE);
