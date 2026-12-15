#!/usr/bin/env tsx
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isMain } from '../lib/is-main';
import { readBuildOutput } from './build-output';
import { renderClientBoundaries } from './client-boundaries';
import {
  countGateScopes,
  parseScanCounts,
  renderScanCounts,
  scanCountRegressions,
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
const REGENERATE = 'pnpm baseline:docs';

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
  if (committed === undefined) {
    return [`${docPath(name)} is missing, run \`${REGENERATE}\``];
  }
  if (name === 'gate-scan-counts') {
    return scanCountRegressions(parseScanCounts(committed), parseScanCounts(fresh));
  }
  return committed === fresh
    ? []
    : [`${docPath(name)} is stale, run \`${REGENERATE}\` and commit the result`];
}

function render(name: DocName, root: string): string {
  if (name === 'route-table') {
    const build = readBuildOutput(root);
    return renderRouteTableDoc(buildRouteTable(build.appPaths, build.prerender));
  }
  const files = repoFiles(root);
  if (name === 'client-boundaries') {
    return renderClientBoundaries(scanBoundaries(root, files).client.map((entry) => entry.path));
  }
  return renderScanCounts(countGateScopes(files));
}

function readCommitted(root: string, name: DocName): string | undefined {
  const path = join(root, docPath(name));
  return existsSync(path) ? readFileSync(path, TEXT_ENCODING) : undefined;
}

function writeAll(root: string, names: readonly DocName[]): number {
  mkdirSync(join(root, DOCS_DIR), { recursive: true });
  for (const name of names) {
    writeFileSync(join(root, docPath(name)), render(name, root), TEXT_ENCODING);
    process.stdout.write(`baseline:docs wrote ${docPath(name)}\n`);
  }
  return 0;
}

function checkAll(root: string, names: readonly DocName[]): number {
  const problems = names.flatMap((name) =>
    checkGeneratedDoc(name, readCommitted(root, name), render(name, root)),
  );
  if (problems.length === 0) {
    process.stdout.write(`baseline:docs --check ok: ${names.join(', ')}\n`);
    return 0;
  }
  process.stderr.write(`${problems.join('\n')}\n`);
  return CHECK_FAILED_EXIT;
}

function main(): number {
  const { values } = parseArgs({
    options: { check: { type: 'boolean', default: false }, only: { type: 'string' } },
  });
  try {
    const names = parseDocNames(values.only);
    return values.check ? checkAll(process.cwd(), names) : writeAll(process.cwd(), names);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return INPUT_MISSING_EXIT;
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = main();
}
