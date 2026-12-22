import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findUnimportedStylesheets } from '@/__tests__/helpers/unimported-stylesheets';
import { listStylesheets, STYLESHEET_ENTRIES } from '@/scripts/lib/css-files';

const ROOT = path.resolve(__dirname, '../..');

const STYLESHEET_COUNT = 43;
const APP_CSS_COUNT = 12;
const DESIGN_SYSTEM_CSS_COUNT = 6;

describe('stylesheet inventory', () => {
  const sheets = listStylesheets(ROOT);

  it('lists every stylesheet the two entries ship, none fewer', () => {
    expect(
      sheets.length,
      'the lister returned a different set than the repo ships; a reader that lists fewer sheets checks less and passes',
    ).toBe(STYLESHEET_COUNT);
  });

  it('splits into the entries, the app/css sheets and the design-system sheets', () => {
    expect(sheets.filter((f) => f.startsWith('app/css/'))).toHaveLength(APP_CSS_COUNT);
    expect(sheets.filter((f) => f.startsWith('design-system/components/'))).toHaveLength(
      DESIGN_SYSTEM_CSS_COUNT,
    );
    for (const entry of STYLESHEET_ENTRIES) expect(sheets).toContain(entry);
  });

  it('leaves no stylesheet under app, features, components or design-system that no entry imports', () => {
    expect(
      findUnimportedStylesheets(ROOT),
      'an unimported stylesheet is never shipped, so a reader that finds it checks CSS the browser never loads',
    ).toEqual([]);
  });

  it('returns sorted repo-relative paths with forward slashes', () => {
    expect(sheets).toEqual([...sheets].sort());
    for (const sheet of sheets) expect(sheet).not.toMatch(/^[./]|\\/);
  });
});
