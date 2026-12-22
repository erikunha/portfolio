import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsOf } from '@/scripts/lib/css-files';

const ROOT = path.resolve(__dirname, '../..');
const GLOBALS_CSS = 'app/globals.css';
const HOME_CSS = 'app/css/home.css';
const FORCED_COLORS = 'forced-colors.css';
const IN_APP_CSS = 'app/css/';
const DESIGN_SYSTEM_PREFIX = 'design-system/';
const NON_PARTIALS = new Set(['theme', 'base', 'animations', 'print', 'forced-colors', 'crt']);

function partials(entry: string): string[] {
  return importsOf(ROOT, entry).filter((file) => {
    if (file.startsWith(DESIGN_SYSTEM_PREFIX)) return false;
    return !(file.startsWith(IN_APP_CSS) && NON_PARTIALS.has(path.basename(file, '.css')));
  });
}

describe('home stylesheet entry', () => {
  it('ends app/globals.css with forced-colors.css, so the forced-colors overrides come after every other partial', () => {
    expect(
      path.basename(importsOf(ROOT, GLOBALS_CSS).at(-1) ?? ''),
      'app/globals.css must import forced-colors.css last',
    ).toBe(FORCED_COLORS);
  });

  it('ships each components partial from exactly one entry', () => {
    const globals = partials(GLOBALS_CSS);
    const home = partials(HOME_CSS);
    expect(
      home.filter((f) => globals.includes(f)),
      'a partial imported by both app/globals.css and app/css/home.css ships twice on the home route and its second copy reorders the cascade there',
    ).toEqual([]);
    expect(home.length, 'app/css/home.css must import the home section partials').toBeGreaterThan(
      0,
    );
  });
});
