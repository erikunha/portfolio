import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_PATH,
  parseLedger,
  renderLedger,
  staleRoutes,
} from '../codegen/generate-sitemap-lastmod';
import { discoverRoutes, routeHashes } from '../lib/sitemap-lastmod';

const ROOT = join(import.meta.dirname, '../..');
const committed = () => parseLedger(readFileSync(join(ROOT, LEDGER_PATH), 'utf8'));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

describe('sitemap lastmod ledger', () => {
  it('matches the files each route renders, so no content changed without a new date', () => {
    expect(
      staleRoutes(committed(), ROOT),
      'run `pnpm generate:lastmod` and commit the result',
    ).toEqual([]);
  });

  it('lists exactly the routes the app serves', () => {
    expect(Object.keys(committed()).sort()).toEqual(Object.keys(discoverRoutes(ROOT)).sort());
  });

  it('dates every route with a calendar day', () => {
    const days = Object.values(committed()).map((entry) => entry.lastModified);
    expect(days.filter((day) => !DAY.test(day))).toEqual([]);
  });

  it('is written in the form the generator renders', () => {
    const text = readFileSync(join(ROOT, LEDGER_PATH), 'utf8');
    expect(renderLedger(parseLedger(text))).toBe(text);
  });

  it('reports a route whose files changed after the ledger was written', () => {
    const changed = { ...committed(), '/': { hash: 'stale', lastModified: '2026-01-01' } };
    expect(staleRoutes(changed, ROOT)).toEqual(['/']);
  });

  it('hashes every discovered route', () => {
    expect(Object.keys(routeHashes(ROOT)).sort()).toEqual(Object.keys(discoverRoutes(ROOT)).sort());
  });
});
