#!/usr/bin/env tsx
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { REGENERATE_COMMAND } from '../codegen/regenerate';
import { isMain } from '../lib/is-main';
import { readBuildOutput } from './build-output';
import { renderClientBoundaries } from './client-boundaries';
import {
  countGateScopes,
  parseScanCounts,
  renderScanCounts,
  scanCountRegressions,
  unreadableScanCounts,
} from './gate-scopes';
import { repoFiles, scanBoundaries } from './repo-scan';
import { buildRouteTable, renderRouteTableDoc } from './route-table';

export const DOC_NAMES = ['route-table', 'client-boundaries', 'gate-scan-counts'] as const;
export type DocName = (typeof DOC_NAMES)[number];

const DOCS_DIR = 'docs/generated';
const TEXT_ENCODING = 'utf8';
const LIST_SEPARATOR = ',';
const CHECK_FAILED_EXIT = 1;
const INPUT_MISSING_EXIT = 2;
const REGENERATE_ROUTE_TABLE = 'pnpm baseline:docs';
const LOWER_FLOOR_HINT =
  'A gate scans fewer files than the committed floor. If they were removed on purpose, run `pnpm baseline:docs --only gate-scan-counts --allow-lower`.';

export function parseDocNames(value: string | undefined): DocName[] {
  if (value === undefined) return [...DOC_NAMES];
  const wanted = value.split(LIST_SEPARATOR).map((name) => name.trim());
  const unknown = wanted.filter((name) => !(DOC_NAMES as readonly string[]).includes(name));
  if (unknown.length > 0) {
    throw new Error(`unknown document ${unknown.join(', ')}, known: ${DOC_NAMES.join(', ')}`);
  }
  return DOC_NAMES.filter((name) => wanted.includes(name));
}

export function docPath(name: DocName): string {
  return `${DOCS_DIR}/${name}.md`;
}

export function checkGeneratedDoc(
  name: DocName,
  committed: string | undefined,
  fresh: string,
): string[] {
  const regenerate = name === 'route-table' ? REGENERATE_ROUTE_TABLE : REGENERATE_COMMAND;
  if (committed === undefined) {
    return [`${docPath(name)} is missing, run \`${regenerate}\``];
  }
  if (name === 'gate-scan-counts') {
    const counts = parseScanCounts(fresh);
    return [
      ...unreadableScanCounts(committed, counts).map(
        (problem) => `${problem}, run \`${regenerate}\``,
      ),
      ...scanCountRegressions(parseScanCounts(committed), counts),
    ];
  }
  return committed === fresh
    ? []
    : [`${docPath(name)} is stale, run \`${regenerate}\` and commit the result`];
}

function render(name: DocName, root: string): string {
  if (name === 'route-table') {
    const build = readBuildOutput(root);
    return renderRouteTableDoc(buildRouteTable(build.appPaths, build.prerender));
  }
  if (name === 'client-boundaries') {
    const { client } = scanBoundaries(root, repoFiles(root));
    return renderClientBoundaries(client.map((entry) => entry.path));
  }
  return renderScanCounts(countGateScopes(repoFiles(root, { untracked: false })));
}

function readCommitted(root: string, name: DocName): string | undefined {
  const path = join(root, docPath(name));
  return existsSync(path) ? readFileSync(path, TEXT_ENCODING) : undefined;
}

function lostFiles(name: DocName, committed: string | undefined, fresh: string): string[] {
  if (name !== 'gate-scan-counts' || committed === undefined) return [];
  return scanCountRegressions(parseScanCounts(committed), parseScanCounts(fresh));
}

function writeAll(root: string, names: readonly DocName[], allowLower: boolean): number {
  mkdirSync(join(root, DOCS_DIR), { recursive: true });
  let status = 0;
  for (const name of names) {
    const fresh = render(name, root);
    const lost = lostFiles(name, readCommitted(root, name), fresh);
    if (lost.length > 0) process.stderr.write(`${lost.join('\n')}\n`);
    if (lost.length > 0 && !allowLower) {
      process.stderr.write(`${docPath(name)} not written. ${LOWER_FLOOR_HINT}\n`);
      status = CHECK_FAILED_EXIT;
      continue;
    }
    writeFileSync(join(root, docPath(name)), fresh, TEXT_ENCODING);
    process.stdout.write(`baseline:docs wrote ${docPath(name)}\n`);
  }
  return status;
}

function checkAll(root: string, names: readonly DocName[]): number {
  const problems = names.flatMap((name) => {
    const committed = readCommitted(root, name);
    const fresh = render(name, root);
    const found = checkGeneratedDoc(name, committed, fresh);
    return lostFiles(name, committed, fresh).length > 0 ? [...found, LOWER_FLOOR_HINT] : found;
  });
  if (problems.length === 0) {
    process.stdout.write(`baseline:docs --check ok: ${names.join(', ')}\n`);
    return 0;
  }
  process.stderr.write(`${problems.join('\n')}\n`);
  return CHECK_FAILED_EXIT;
}

function main(): number {
  const { values } = parseArgs({
    options: {
      'allow-lower': { type: 'boolean', default: false },
      check: { type: 'boolean', default: false },
      only: { type: 'string' },
    },
  });
  try {
    const names = parseDocNames(values.only);
    return values.check
      ? checkAll(process.cwd(), names)
      : writeAll(process.cwd(), names, values['allow-lower']);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return INPUT_MISSING_EXIT;
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = main();
}
