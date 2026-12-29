import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss, { type AtRule, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';
import { listFiles } from '@/scripts/lib/walk';

const ROOT = path.resolve(__dirname, '../..');
const SOURCE_DIRS = ['app', 'components', 'features', 'design-system', 'lib'];
const SKIP_DIRS: ReadonlySet<string> = new Set(['node_modules']);
const LAYER_HINT = 'will-change';
const SWITCH_VARIANT = /^(?:reveal-)?motion-o(?:n|ff)$/;
const NESTING = '&';
const FORGIVING_LIST = /^:(?:is|where)\((.*)\)$/s;
const ARGUMENTS = String.raw`\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)`;
const FUNCTIONAL = new RegExp(`:[\\w-]+${ARGUMENTS}`, 'g');
const ALTERNATIVES = new RegExp(`:(?:is|where)${ARGUMENTS}`, 'g');
const SWITCH_ATTRIBUTE = '[data-motion';
const NARROW_FEATURE = /[.#[]/;
const RARE_TAGS: ReadonlySet<string> = new Set(['img']);
const COMBINATORS: ReadonlySet<string> = new Set([' ', '>', '+', '~']);
const LIST: ReadonlySet<string> = new Set([',']);

function splitTopLevel(selector: string, separators: ReadonlySet<string>): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const character of selector) {
    if (character === '(' || character === '[') depth += 1;
    if (character === ')' || character === ']') depth -= 1;
    if (depth === 0 && separators.has(character)) {
      parts.push(current);
      current = '';
    } else {
      current += character;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function lastCompound(selector: string): string {
  return splitTopLevel(selector, COMBINATORS).at(-1) ?? '';
}

function isNarrow(subject: string): boolean {
  const own = subject.replace(FUNCTIONAL, '');
  if (NARROW_FEATURE.test(own) || RARE_TAGS.has(own)) return true;
  return [...subject.matchAll(ALTERNATIVES)].some(([, list = '']) =>
    splitTopLevel(list, LIST).every((choice) => isNarrow(lastCompound(choice))),
  );
}

function enclosingRule(start: Rule | AtRule): Rule | undefined {
  let node = start.parent;
  while (node !== undefined && node.type !== 'rule') node = node.parent as Rule['parent'];
  return node as Rule | undefined;
}

function enclosingSelectors(rule: Rule): string[] {
  return enclosingRule(rule)?.selectors ?? [];
}

function subjects(selector: string, rule: Rule): string[] {
  const subject = splitTopLevel(selector.replace(/\s+/g, ' '), COMBINATORS).at(-1) ?? '';
  const list = FORGIVING_LIST.exec(subject)?.[1];
  if (list !== undefined)
    return splitTopLevel(list, new Set([','])).flatMap((entry) => subjects(entry, rule));
  const parents = enclosingSelectors(rule);
  if (!subject.startsWith(NESTING) || isNarrow(subject) || parents.length === 0) return [subject];
  return parents.flatMap((parent) => subjects(parent, enclosingRule(rule) as Rule));
}

function switchedRules(css: string): Set<Rule> {
  const found = new Set<Rule>();
  const sheet = postcss.parse(css);
  sheet.walkRules((rule) => {
    if (rule.selector.includes(SWITCH_ATTRIBUTE)) found.add(rule);
  });
  sheet.walkAtRules('variant', (variant: AtRule) => {
    if (!SWITCH_VARIANT.test(variant.params)) return;
    const styled = enclosingRule(variant);
    if (styled !== undefined) found.add(styled);
    variant.walkRules((rule) => {
      found.add(rule);
    });
  });
  return found;
}

function wideSwitchSelectors(css: string): string[] {
  return [...switchedRules(css)].flatMap((rule) =>
    rule.selectors
      .filter((selector) => !subjects(selector, rule).every(isNarrow))
      .map((selector) => selector.replace(/\s+/g, ' ')),
  );
}

function switchedLayerHints(css: string): string[] {
  const hints: string[] = [];
  postcss.parse(css).walkAtRules('variant', (variant) => {
    if (!SWITCH_VARIANT.test(variant.params)) return;
    variant.walkDecls(LAYER_HINT, (declaration) => {
      hints.push(declaration.toString());
    });
  });
  return hints;
}

const stylesheets = SOURCE_DIRS.flatMap((dir) =>
  listFiles(path.join(ROOT, dir), {
    include: (name) => name.endsWith('.css'),
    skipDirs: SKIP_DIRS,
  }).map((file) => path.join(dir, file)),
);

describe('the restyle a MOTION flip causes', () => {
  it.each([
    '.menu[data-exiting] .list > :not(.slot) { @variant motion-on { animation: none } }',
    '.progress > span { @variant motion-off { animation: none } }',
    '@variant motion-on { .panel * { animation: none } }',
    '.list > span { @media (min-width: 48rem) { @variant motion-on { animation: none } } }',
    '.progress > span { &::after { @variant reveal-motion-on { animation: none } } }',
    '.a > span:has(.x) { @variant motion-off { animation: none } }',
    '.a *:is(.b, span) { @variant motion-off { animation: none } }',
    'body[data-motion="reduce"] .a span { animation: none }',
  ])('counts %s as a restyle of every element or every tag', (css) => {
    expect(wideSwitchSelectors(css)).toHaveLength(1);
  });

  it('accepts a subject the flip can find by class, attribute or a rare tag', () => {
    const css =
      '.a { @variant motion-off { x: y } &::after { @variant motion-on { x: y } } } .b img { @variant motion-on { x: y } } .c :is(.d, .e > .f) { @variant motion-on { x: y } }';
    expect(wideSwitchSelectors(css)).toEqual([]);
  });

  it('finds the stylesheets it guards', () => {
    expect(
      stylesheets.some(
        (file) => switchedRules(readFileSync(path.join(ROOT, file), 'utf8')).size > 0,
      ),
    ).toBe(true);
  });

  it('keeps every shipped switch rule aimed at a class, an id or an attribute', () => {
    const wide = stylesheets.flatMap((file) =>
      wideSwitchSelectors(readFileSync(path.join(ROOT, file), 'utf8')).map(
        (selector) => `${file}: ${selector}`,
      ),
    );
    expect(
      wide,
      'body[data-motion] flips at run time: a switch variant on a universal or a bare tag restyles the whole page. Set a custom property on a classed ancestor under the variant and read it below',
    ).toEqual([]);
  });

  it('keeps every compositor layer across a flip, because releasing one repaints the page under it', () => {
    const released = stylesheets.flatMap((file) =>
      switchedLayerHints(readFileSync(path.join(ROOT, file), 'utf8')).map(
        (declaration) => `${file}: ${declaration}`,
      ),
    );
    expect(released).toEqual([]);
  });
});
