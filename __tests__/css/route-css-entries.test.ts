import { readFileSync } from 'node:fs';
import path from 'node:path';
import tailwind from '@tailwindcss/postcss';
import postcss from 'postcss';
import { beforeAll, describe, expect, it } from 'vitest';
import { importsOf, listStylesheets, ROUTE_STYLESHEET_ENTRIES } from '@/scripts/lib/css-files';
import { listFiles } from '@/scripts/lib/walk';

const ROOT = path.resolve(__dirname, '../..');
const BLOCKING_ENTRIES = ['app/globals.css', 'app/css/home.css'];
const SOURCE_ROOTS = ['app', 'features', 'components', 'design-system'];
const SOURCE_FILE = /(?<!\.(?:test|e2e|spec|setup))\.(?:tsx?|mdx)$/;
const ENTRY_IMPORT = /^import\s+['"]@\/(app\/css\/(?:reading|links|design-system)\.css)['"];/gm;
const RENDERS_READING = /from '@\/features\/reading\/ui\/(?:CvPage|PrivacyPage|SummaryPage)'/;
const RENDERS_LINKS = /from '@\/features\/links\/ui\/LinksPage'/;
const DESIGN_SYSTEM_LAYOUT = 'app/(en)/design-system/layout.tsx';
const PAGE_ROOT = `${SOURCE_ROOTS[0]}/`;
const DECLARATION = /(--[\w-]+)\s*:/g;
const REFERENCE_WITHOUT_FALLBACK = /var\(\s*(--[\w-]+)\s*\)/g;
const NESTED_NOT = /\(\s*not\s|\band\s+not\s*\(/;
const MEDIA_PRELUDE = /@media([^{]*)\{/g;
const COMPILE_TIMEOUT_MS = 120_000;

const ROUTE_SHEETS: Record<string, string[]> = {
  'app/css/reading.css': ['features/reading/ui/reading.css'],
  'app/css/links.css': [
    'features/links/ui/links.css',
    'features/links/ui/links-ui.css',
    'features/links/ui/links-cards.css',
  ],
  'app/css/design-system.css': [
    'app/(en)/design-system/_components/docs.css',
    'app/(en)/design-system/_components/design-system.css',
  ],
};

function read(file: string): string {
  // behavioral-test-allow: which module imports which stylesheet is a build input; jsdom loads no CSS
  return readFileSync(path.join(ROOT, file), 'utf8');
}

const sources = SOURCE_ROOTS.flatMap((top) =>
  listFiles(path.join(ROOT, top), { include: (name) => SOURCE_FILE.test(name) }).map((rel) =>
    path.posix.join(top, rel.split(path.sep).join('/')),
  ),
);

function pagesRendering(component: RegExp): string[] {
  const pages = sources.filter((file) => file.startsWith(PAGE_ROOT));
  return pages.filter((file) => component.test(read(file)));
}

async function compile(entry: string): Promise<string> {
  const from = path.join(ROOT, entry);
  const result = await postcss([tailwind({ base: ROOT, optimize: { minify: false } })]).process(
    read(entry),
    { from },
  );
  return result.css;
}

describe('route stylesheet entries', () => {
  it('lists an expectation for every route entry', () => {
    expect(Object.keys(ROUTE_SHEETS).sort()).toEqual([...ROUTE_STYLESHEET_ENTRIES].sort());
  });

  it.each(Object.entries(ROUTE_SHEETS))('%s ships its page group sheets in order', (entry, own) => {
    expect(importsOf(ROOT, entry)).toEqual(own);
  });

  it('keeps every route-only sheet out of the stylesheets the home page blocks on', () => {
    const blocking = listStylesheets(ROOT, BLOCKING_ENTRIES);
    const routeOnly = Object.values(ROUTE_SHEETS).flat();
    expect(blocking.filter((file) => routeOnly.includes(file))).toEqual([]);
  });

  it('imports each entry from the pages of its group and from nowhere else', () => {
    const reading = pagesRendering(RENDERS_READING);
    const links = pagesRendering(RENDERS_LINKS);
    expect(reading.length, 'no page renders a reading view').toBeGreaterThan(0);
    expect(links.length, 'no page renders the links view').toBeGreaterThan(0);

    const expected = Object.fromEntries([
      ...reading.map((file) => [file, ['app/css/reading.css']]),
      ...links.map((file) => [file, ['app/css/links.css']]),
      [DESIGN_SYSTEM_LAYOUT, ['app/css/links.css', 'app/css/design-system.css']],
    ]);
    const actual = Object.fromEntries(
      sources
        .map((file) => [file, Array.from(read(file).matchAll(ENTRY_IMPORT), (m) => m[1])] as const)
        .filter(([, entries]) => entries.length > 0),
    );
    expect(actual).toEqual(expected);
  });
});

describe('compiled route stylesheets', () => {
  let globals = '';
  const compiled = new Map<string, string>();

  beforeAll(async () => {
    // behavioral-test-allow: the compiled output of the real stylesheet is the property under test
    globals = await compile('app/globals.css');
    for (const entry of ROUTE_STYLESHEET_ENTRIES) compiled.set(entry, await compile(entry));
  }, COMPILE_TIMEOUT_MS);

  it.each([...ROUTE_STYLESHEET_ENTRIES])('%s reads no custom property nobody defines', (entry) => {
    const css = compiled.get(entry) ?? '';
    const defined = new Set(Array.from(`${globals}\n${css}`.matchAll(DECLARATION), (m) => m[1]));
    const used = Array.from(css.matchAll(REFERENCE_WITHOUT_FALLBACK), (m) => m[1]);
    expect(used.length, `${entry} compiled to no custom property reference`).toBeGreaterThan(0);
    expect([...new Set(used.filter((name) => !defined.has(name)))]).toEqual([]);
  });

  it.each([...ROUTE_STYLESHEET_ENTRIES])(
    '%s emits no media condition with a not inside parentheses',
    (entry) => {
      const preludes = Array.from((compiled.get(entry) ?? '').matchAll(MEDIA_PRELUDE), (m) =>
        (m[1] ?? '').trim(),
      );
      expect(preludes.length, `${entry} compiled to no media query`).toBeGreaterThan(0);
      expect(preludes.filter((prelude) => NESTED_NOT.test(prelude))).toEqual([]);
    },
  );
});
