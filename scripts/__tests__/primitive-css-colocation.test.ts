import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { readStylesheets } from '@/__tests__/helpers/stylesheets';

const ROOT = path.resolve(__dirname, '../..');
const COMPONENT_DIR = path.join(ROOT, 'design-system/components');
const OVERRIDE_LAYER_SHEETS = new Set(['forced-colors.css', 'print.css']);
const CLASS_TOKEN = /\.[\w-]+/g;
const KEYFRAMES = /keyframes$/;

const PRIMITIVES = [
  { name: 'Button', classNames: ['.btn'] },
  { name: 'KbdKey', classNames: ['.kbd-key', '.kbd-key-sm'] },
  { name: 'Badge', classNames: ['.badge', '.badge-sm', '.badge-dot'] },
  { name: 'NavItem', classNames: ['.nav-item'] },
  { name: 'BrandIcon', classNames: ['.brand-icon'] },
  { name: 'Panel', classNames: ['.panel', '.panel-head', '.panel-title', '.panel-marker'] },
];

function selectorsOf(file: string): string[] {
  // behavioral-test-allow: reads shipped stylesheets to check which file owns a selector; jsdom cannot evaluate where a rule lives
  const source = readFileSync(file, 'utf-8');
  const selectors: string[] = [];
  postcss.parse(source).walkRules((rule) => {
    const parent = rule.parent;
    if (parent?.type === 'atrule' && KEYFRAMES.test((parent as postcss.AtRule).name)) return;
    selectors.push(...rule.selectors);
  });
  return selectors;
}

function classesOf(selector: string): string[] {
  return selector.match(CLASS_TOKEN) ?? [];
}

function onlyStylesPrimitive(selector: string, classNames: string[]): boolean {
  const classes = classesOf(selector);
  return classes.length > 0 && classes.every((token) => classNames.includes(token));
}

const DESIGN_SYSTEM_PREFIX = 'design-system/';

const partials = readStylesheets(ROOT)
  .map(({ file }) => file)
  .filter(
    (file) =>
      !file.startsWith(DESIGN_SYSTEM_PREFIX) && !OVERRIDE_LAYER_SHEETS.has(path.basename(file)),
  );

describe.each(PRIMITIVES)('$name stylesheet colocation', ({ name, classNames }) => {
  const ownFile = path.join(COMPONENT_DIR, name, `${name}.css`);

  it('holds the base rules in its own stylesheet', () => {
    const own = selectorsOf(ownFile);
    expect(own.some((selector) => onlyStylesPrimitive(selector, classNames))).toBe(true);
  });

  it('holds no selector that names another component', () => {
    const foreign = selectorsOf(ownFile).filter(
      (selector) => !classesOf(selector).some((token) => classNames.includes(token)),
    );
    expect(foreign).toEqual([]);
  });

  it.each(partials)('leaves no rule in %s that styles only the primitive', (partial) => {
    const stray = selectorsOf(path.join(ROOT, partial)).filter((selector) =>
      onlyStylesPrimitive(selector, classNames),
    );
    expect(stray).toEqual([]);
  });
});
