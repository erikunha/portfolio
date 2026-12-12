#!/usr/bin/env tsx
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from '../lib/is-main';
import { type Ledger, ledgerDrift, refreshLedger, routeHashes } from '../lib/sitemap-lastmod';

export const LEDGER_PATH = 'app/_lib/sitemap-lastmod.json';

const COMMAND = 'pnpm generate:lastmod';
const CHECK_FLAG = '--check';
const JSON_INDENT = 2;
const LINE_BREAK = '\n';
const FAILURE_EXIT_CODE = 1;
const ISO_DAY_LENGTH = 10;

export function parseLedger(text: string): Ledger {
  return JSON.parse(text) as Ledger;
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
  const previous = existsSync(path) ? parseLedger(readFileSync(path, 'utf8')) : {};
  if (process.argv.includes(CHECK_FLAG)) {
    const stale = staleRoutes(previous, root);
    if (stale.length > 0) {
      console.error(
        `${stale.join(', ')} stale in ${LEDGER_PATH}: run \`${COMMAND}\` and commit the result`,
      );
      process.exit(FAILURE_EXIT_CODE);
    }
  } else {
    const today = new Date().toISOString().slice(0, ISO_DAY_LENGTH);
    writeFileSync(path, renderLedger(refreshLedger(previous, routeHashes(root), today)));
  }
}
