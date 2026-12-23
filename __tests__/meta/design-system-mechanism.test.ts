import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { productionSources } from '../helpers/production-sources';

const ROOT = path.resolve(__dirname, '../..');
const COMPONENT_DIR = path.join(ROOT, 'design-system/components');
const DOCS_DIR = path.join(ROOT, 'app/(en)/design-system/primitives');
const DOCS_PREFIX = 'app/(en)/design-system/';
const PRODUCTION_ROOTS = ['app', 'components', 'features', 'content', 'lib'];
const DOCS_ONLY_MARKER = /^Status: docs-only\./m;

const STRING_LITERAL = /'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g;
const UTILITY =
  /^(?:[^\s:]+:)*(?:(?:inline-)?(?:flex|block|grid)|uppercase|border|rounded|transition|(?:items|justify|gap|p[xytrbl]?|m[xytrbl]?|w|h|min|max|text|bg|border|rounded|font|tracking|leading|whitespace|order)-.+)$/;
const DESIGN_SYSTEM_IMPORT =
  /import\s+(?!type\b)\{([^}]*)\}\s*from\s*'@\/design-system(?:\/[^']*)?'/g;

type Component = {
  name: string;
  source: string;
  hasStylesheet: boolean;
  hasConsumer: boolean;
  docs: string;
};

function usesUtilities(source: string): boolean {
  const body = source.replace(/^import\s[^;]*;/gm, '');
  return [...body.matchAll(STRING_LITERAL)].some((match) =>
    (match[1] ?? match[2] ?? match[3] ?? '').split(/\s+/).some((token) => UTILITY.test(token)),
  );
}

function isMixed({ hasStylesheet, source }: Component): boolean {
  return hasStylesheet && usesUtilities(source);
}

function isUnaccounted({ hasConsumer, docs }: Component): boolean {
  return !hasConsumer && !DOCS_ONLY_MARKER.test(docs);
}

function importedNames(sources: Iterable<[string, string]>): Set<string> {
  const names = new Set<string>();
  for (const [file, text] of sources) {
    if (file.startsWith(DOCS_PREFIX)) continue;
    for (const match of text.matchAll(DESIGN_SYSTEM_IMPORT)) {
      for (const specifier of (match[1] ?? '').split(',')) {
        const name = specifier.trim();
        if (name && !name.startsWith('type ')) names.add(name.split(/\s+/)[0] ?? name);
      }
    }
  }
  return names;
}

function read(file: string): string {
  // behavioral-test-allow: the component source and its docs record are the property under test, not a render
  return existsSync(file) ? readFileSync(file, 'utf-8') : '';
}

function findComponents(): Component[] {
  const consumed = importedNames(productionSources(PRODUCTION_ROOTS));
  return readdirSync(COMPONENT_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => {
      const dir = path.join(COMPONENT_DIR, name);
      const slug = name.replace(/(?<=[a-z])(?=[A-Z])/g, '-').toLowerCase();
      return {
        name,
        source: read(path.join(dir, `${name}.tsx`)),
        hasStylesheet: readdirSync(dir).some((file) => file.endsWith('.css')),
        hasConsumer: consumed.has(name),
        docs: read(path.join(DOCS_DIR, slug, 'page.mdx')),
      };
    });
}

const components = findComponents();
const fixture: Component = {
  name: 'Fixture',
  source: `export const Fixture = () => <i className="fixture" />;`,
  hasStylesheet: true,
  hasConsumer: true,
  docs: '',
};

describe('design-system styling mechanism and consumers', () => {
  it('finds every component with its source', () => {
    expect(components.map((component) => component.name)).toEqual(
      expect.arrayContaining(['Badge', 'Button', 'KbdKey', 'WindowChrome']),
    );
    expect(components.filter((component) => component.source === '')).toEqual([]);
  });

  it('holds no component that mixes a stylesheet with utility classes', () => {
    expect(components.filter(isMixed).map((component) => component.name)).toEqual([]);
  });

  it('gives every component a production consumer or a docs-only record', () => {
    expect(components.filter(isUnaccounted).map((component) => component.name)).toEqual([]);
  });

  it('flags a fixture that mixes mechanisms', () => {
    expect(isMixed(fixture)).toBe(false);
    expect(isMixed({ ...fixture, source: `<i className="fixture inline-flex px-1" />` })).toBe(
      true,
    );
  });

  it('flags a fixture with no consumer and no docs-only record', () => {
    const unused = { ...fixture, hasConsumer: false };
    expect(isUnaccounted(unused)).toBe(true);
    expect(isUnaccounted({ ...unused, docs: 'Status: docs-only. No page renders it.' })).toBe(
      false,
    );
  });

  it('counts no docs page and no type import as a consumer', () => {
    const names = importedNames([
      [`${DOCS_PREFIX}x.tsx`, `import { KbdKey } from '@/design-system';`],
      ['features/x.tsx', `import { type BadgeProps, Button } from '@/design-system';`],
    ]);
    expect([...names]).toEqual(['Button']);
  });
});
