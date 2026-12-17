import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { componentsCssFiles, readComponentsCss, readComponentsCssRaw } from './components-css';

const CSS_DIR = path.resolve(__dirname, '../../app/css');
const GLOBALS_CSS = path.resolve(__dirname, '../../app/globals.css');
const HOME_CSS = path.join(CSS_DIR, 'home.css');
const PARTIAL = /^components-.+\.css$/;

const HOTTEST_TAKES_MARKER = '#sec-hottest-takes > header h2';
const CAREER_MARKER = '.career-section';

function homeCascadeOrder(): string[] {
  // behavioral-test-allow: reads the shipped stylesheet entrypoints; jsdom cannot evaluate CSS cascade order
  const globals = readFileSync(GLOBALS_CSS, 'utf-8');
  // behavioral-test-allow: reads the home stylesheet entrypoint, which the home route loads after app/globals.css
  const home = readFileSync(HOME_CSS, 'utf-8');
  return [
    ...Array.from(
      globals.matchAll(/@import\s+"\.\/css\/(components-[^"]+\.css)";/g),
      (m) => `app/css/${m[1] ?? ''}`,
    ),
    ...Array.from(
      home.matchAll(/@import\s+"\.\/(components-[^"]+\.css)";/g),
      (m) => `app/css/${m[1] ?? ''}`,
    ),
  ];
}

describe('components partial order', () => {
  it('lists the partials in the home cascade order: app/globals.css, then app/css/home.css', () => {
    expect(
      componentsCssFiles(),
      'the helper must return the partials in the order the home route loads them (every app/globals.css import, then every app/css/home.css import), because that order is the cascade the browser resolves. An alphabetical order concatenates the stylesheet in an order no browser ever produces, so a last-match-wins assertion over it can disagree with the real cascade.',
    ).toEqual(homeCascadeOrder());
  });

  it('orders the partials so a later @import wins the cascade for a same-specificity rule', () => {
    const files = componentsCssFiles();
    const hottestTakes = files.indexOf('app/css/components-hottest-takes.css');
    const career = files.indexOf('app/css/components-career.css');
    expect(
      hottestTakes,
      'components-hottest-takes.css is imported first and must be found',
    ).toBeGreaterThanOrEqual(0);
    expect(
      career,
      'components-career.css is imported by app/css/home.css and must be found',
    ).toBeGreaterThanOrEqual(0);
    expect(
      hottestTakes,
      'components-hottest-takes.css is imported before components-career.css, so it must come first in the helper order. Alphabetically career comes first, which reverses the cascade for any selector both partials define.',
    ).toBeLessThan(career);

    const css = readComponentsCss();
    expect(
      css.indexOf(HOTTEST_TAKES_MARKER),
      'the hottest-takes rule must be in the concatenated stylesheet',
    ).toBeGreaterThanOrEqual(0);
    expect(
      css.indexOf(CAREER_MARKER),
      'the career rule must be in the concatenated stylesheet',
    ).toBeGreaterThanOrEqual(0);
    expect(
      css.indexOf(HOTTEST_TAKES_MARKER),
      'the concatenated stylesheet must place the hottest-takes rule before the career rule, so that a last-match-wins assertion sees the same cascade the browser resolves.',
    ).toBeLessThan(css.indexOf(CAREER_MARKER));
  });

  it('covers every components-*.css partial that exists on disk', () => {
    const onDisk = readdirSync(CSS_DIR).filter((f) => PARTIAL.test(f));
    expect(
      [...componentsCssFiles()].sort(),
      'every app/css/components-*.css partial must be imported by app/globals.css or app/css/home.css, because an unimported partial is never shipped and a stylesheet assertion that read it would pass against CSS the browser never loads.',
    ).toEqual(onDisk.map((f) => `app/css/${f}`).sort());
  });
});

const roots: string[] = [];

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'components-css-'));
  roots.push(root);
  const all = { 'app/globals.css': '', 'app/css/home.css': '', ...files };
  for (const [rel, source] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), source);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('components partials outside app/css', () => {
  const nested = {
    'app/globals.css':
      '@import "./css/theme.css";\n@import "../features/x/ui/deep/x.css";\n@import "./css/forced-colors.css";\n',
    'app/css/home.css': '@import "../../components/Y/Y.css";\n',
    'app/css/theme.css': '.theme { color: red; }\n',
    'app/css/forced-colors.css': '.fc { color: red; }\n',
    'features/x/ui/deep/x.css': '.x { color: red; }\n',
    'components/Y/Y.css': '.y { color: red; }\n',
  };

  it('lists a partial imported from a nested folder, in cascade order, and not the non-partials', () => {
    expect(componentsCssFiles(repo(nested))).toEqual([
      'features/x/ui/deep/x.css',
      'components/Y/Y.css',
    ]);
  });

  it('reads the nested partials into the concatenated stylesheet', () => {
    const css = readComponentsCssRaw(repo(nested));
    expect(css).toContain('.x { color: red; }');
    expect(css).toContain('.y { color: red; }');
    expect(css).not.toContain('.theme');
  });

  it('throws on a stylesheet under a project folder that no entry imports', () => {
    const root = repo({ ...nested, 'features/lost/ui/lost.css': '.lost { color: red; }\n' });
    expect(() => componentsCssFiles(root)).toThrow(/features\/lost\/ui\/lost\.css/);
  });
});
