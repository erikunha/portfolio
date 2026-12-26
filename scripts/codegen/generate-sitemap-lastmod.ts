#!/usr/bin/env tsx
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from '../lib/is-main';
import { type Ledger, ledgerDrift, refreshLedger, routeHashes } from '../lib/sitemap-lastmod';
import { REGENERATE_COMMAND } from './regenerate';

export const LEDGER_PATH = 'lib/discovery/sitemap-lastmod.json';

const CHECK_FLAG = '--check';
const JSON_INDENT = 2;
const LINE_BREAK = '\n';
const FAILURE_EXIT_CODE = 1;
const ISO_DAY_LENGTH = 10;

type ConflictRegion = 'shared' | 'ours' | 'base' | 'theirs';

const REGION_AFTER_MARKER: readonly (readonly [string, ConflictRegion])[] = [
  ['<<<<<<<', 'ours'],
  ['|||||||', 'base'],
  ['=======', 'theirs'],
  ['>>>>>>>', 'shared'],
];

export function parseLedger(text: string): Ledger {
  return JSON.parse(text) as Ledger;
}

function conflictSides(text: string): string[] {
  const ours: string[] = [];
  const theirs: string[] = [];
  let region: ConflictRegion = 'shared';
  for (const line of text.split(LINE_BREAK)) {
    const marker = REGION_AFTER_MARKER.find(([start]) => line.startsWith(start));
    if (marker !== undefined) {
      region = marker[1];
      continue;
    }
    if (region === 'shared' || region === 'ours') ours.push(line);
    if (region === 'shared' || region === 'theirs') theirs.push(line);
  }
  return [ours.join(LINE_BREAK), theirs.join(LINE_BREAK)];
}

export function previousLedger(text: string, hashes: Record<string, string>): Ledger {
  const sides = conflictSides(text).map(parseLedger);
  return Object.fromEntries(
    Object.entries(hashes).flatMap(([route, hash]): [string, Ledger[string]][] => {
      const [latest] = sides
        .flatMap((side) => side[route] ?? [])
        .filter((entry) => entry.hash === hash)
        .sort((a, b) => b.lastModified.localeCompare(a.lastModified));
      return latest === undefined ? [] : [[route, latest]];
    }),
  );
}

export function renderLedger(ledger: Ledger): string {
  return `${JSON.stringify(ledger, null, JSON_INDENT)}${LINE_BREAK}`;
}

export function staleRoutes(ledger: Ledger, root: string): string[] {
  return ledgerDrift(ledger, routeHashes(root));
}

if (isMain(import.meta.url)) {
  const root = join(import.meta.dirname, '../..');
  const path = join(root, LEDGER_PATH);
  const committed = existsSync(path) ? readFileSync(path, 'utf8') : '{}';
  if (process.argv.includes(CHECK_FLAG)) {
    const stale = staleRoutes(parseLedger(committed), root);
    if (stale.length > 0) {
      console.error(
        `${stale.join(', ')} stale in ${LEDGER_PATH}: run \`${REGENERATE_COMMAND}\` and commit the result`,
      );
      process.exit(FAILURE_EXIT_CODE);
    }
  } else {
    const today = new Date().toISOString().slice(0, ISO_DAY_LENGTH);
    const hashes = routeHashes(root);
    const previous = previousLedger(committed, hashes);
    writeFileSync(path, renderLedger(refreshLedger(previous, hashes, today)));
  }
}
