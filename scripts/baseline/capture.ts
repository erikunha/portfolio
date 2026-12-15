#!/usr/bin/env tsx
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gitText } from '../lib/git';
import { isMain } from '../lib/is-main';
import { writeSnapshot } from './artifact';
import { type BuildOutput, ROUTES_MANIFEST_KEYS, readBuildOutput } from './build-output';
import { inventoryLines } from './client-boundaries';
import { describeBinary, extractHeadMetadata, parseJsonBody, stylesheetHrefs } from './discovery';
import { renderFirstLoadJs } from './first-load';
import { countGateScopes } from './gate-scopes';
import {
  type HeaderEntry,
  normalizeBuildReferences,
  normalizeHeaders,
  normalizeHtml,
  stripFlightScripts,
} from './normalize';
import { repoFiles, scanBoundaries } from './repo-scan';
import { buildRouteTable, renderRouteTableText, stablePrerenderJson } from './route-table';
import { type Fetched, fetchPath, type ServerSession, startServer } from './server';
import {
  BINARY_TARGETS,
  fileSlug,
  HEADER_TARGETS,
  HTML_ROUTES,
  JSON_TARGETS,
  MCP_ACCEPT,
  MCP_PATH,
  MCP_TOOLS_REQUEST,
  routeSlug,
  TEXT_TARGETS,
} from './targets';

export interface CaptureOptions {
  root: string;
  out: string;
}

type Files = Record<string, string>;

export const DEFAULT_CAPTURE_DIR = '.baseline';

const JSON_INDENT = 2;
const LINE_BREAK = '\n';
const FIELD_SEPARATOR = '\t';
const META_SCHEMA_VERSION = 1;
const HASH_ALGORITHM = 'sha256';
const TEXT_ENCODING = 'utf8';
const NEXT_STATIC_PREFIX = '/_next/';
const NEXT_DIR = '.next';
const CHUNK_SCRIPT = /<script src="(\/_next\/static\/chunks\/[^"]+\.js)"/;
const STATIC_CHUNK_SLUG = 'static-chunk';
const SERVER_STATUS_ERROR_FLOOR = 500;

function rejectServerError(path: string, response: Fetched): Fetched {
  if (response.status >= SERVER_STATUS_ERROR_FLOOR) {
    throw new Error(
      `${path} answered ${response.status}, a capture of a failing server proves nothing`,
    );
  }
  return response;
}

function statusLine(response: Fetched): string {
  return `:status ${response.status}${LINE_BREAK}`;
}

function sha256(content: string | Buffer): string {
  return createHash(HASH_ALGORITHM).update(content).digest('hex');
}

function jsonText(value: unknown): string {
  return `${JSON.stringify(value, null, JSON_INDENT)}${LINE_BREAK}`;
}

function buildFiles(build: BuildOutput): Files {
  const table = renderRouteTableText(buildRouteTable(build.appPaths, build.prerender));
  const config = Object.fromEntries(
    ROUTES_MANIFEST_KEYS.map((key) => [key, build.routesManifest[key]]),
  );
  return {
    'routes/route-table.txt': table,
    'routes/prerender-manifest.json': stablePrerenderJson(build.prerender),
    'config/routes-manifest.json': jsonText(config),
    'js/first-load.txt': renderFirstLoadJs(build.firstLoad, build.global),
  };
}

function repoFilesAndCounts(root: string, build: BuildOutput): Files {
  const files = repoFiles(root);
  const boundaries = scanBoundaries(root, files);
  const counts = {
    ...countGateScopes(files),
    'check-bundle-size': build.global.chunks,
    'check-route-js': build.firstLoad.length,
  };
  const countLines = Object.entries(counts)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([gate, count]) => `${gate}${FIELD_SEPARATOR}${count}${LINE_BREAK}`)
    .join('');
  return {
    'boundaries/use-client.txt': inventoryLines(boundaries.client),
    'boundaries/use-server.txt': inventoryLines(boundaries.useServer),
    'boundaries/server-only.txt': inventoryLines(boundaries.serverOnly),
    'gates/scan-counts.txt': countLines,
  };
}

function stylesheetLines(root: string, html: string, buildId: string): string {
  return stylesheetHrefs(html)
    .map((href, index) => {
      const css = readFileSync(
        join(root, NEXT_DIR, href.slice(NEXT_STATIC_PREFIX.length)),
        TEXT_ENCODING,
      );
      const normalized = normalizeBuildReferences(css, { buildId });
      return [index, Buffer.byteLength(normalized), sha256(normalized)].join(FIELD_SEPARATOR);
    })
    .map((line) => `${line}${LINE_BREAK}`)
    .join('');
}

async function htmlFiles(session: ServerSession, root: string, build: BuildOutput): Promise<Files> {
  const files: Files = {};
  const options = { buildId: build.buildId };
  for (const route of HTML_ROUTES) {
    const response = rejectServerError(route, await fetchPath(session.baseUrl, route));
    const html = response.body.toString(TEXT_ENCODING);
    const slug = routeSlug(route);
    files[`html/${slug}.html`] = normalizeHtml(html, options);
    files[`html/${slug}.dom.html`] = normalizeHtml(stripFlightScripts(html), options);
    files[`html/${slug}.status`] = `${response.status}${LINE_BREAK}`;
    files[`head/${slug}.txt`] = extractHeadMetadata(html);
    files[`css/${slug}.txt`] = stylesheetLines(root, html, build.buildId);
  }
  return files;
}

async function headerFiles(session: ServerSession, buildId: string): Promise<Files> {
  const files: Files = {};
  const options = { buildId };
  const home = await fetchPath(session.baseUrl, '/');
  const chunk = CHUNK_SCRIPT.exec(home.body.toString(TEXT_ENCODING))?.[1];
  const targets: [string, string][] = HEADER_TARGETS.map((path) => [
    fileSlug(path) || 'root',
    path,
  ]);
  if (chunk !== undefined) targets.push([STATIC_CHUNK_SLUG, chunk]);
  for (const [slug, path] of targets) {
    const response = await fetchPath(session.baseUrl, path);
    files[`headers/${slug}.txt`] =
      `${statusLine(response)}${normalizeHeaders(response.headers as HeaderEntry[], options)}`;
  }
  return files;
}

async function discoveryFiles(session: ServerSession): Promise<Files> {
  const files: Files = {};
  for (const path of TEXT_TARGETS) {
    const response = rejectServerError(path, await fetchPath(session.baseUrl, path));
    files[`discovery/${fileSlug(path)}`] =
      `${statusLine(response)}${response.body.toString(TEXT_ENCODING)}`;
  }
  for (const path of JSON_TARGETS) {
    const response = rejectServerError(path, await fetchPath(session.baseUrl, path));
    files[`discovery/${fileSlug(path)}`] = parseJsonBody(response.body.toString(TEXT_ENCODING));
  }
  const binaries: string[] = [];
  for (const path of BINARY_TARGETS) {
    const response = rejectServerError(path, await fetchPath(session.baseUrl, path));
    binaries.push(`${path}${FIELD_SEPARATOR}${describeBinary(response.body)}`);
  }
  files['discovery/binaries.txt'] = binaries.join('');
  const mcp = rejectServerError(
    MCP_PATH,
    await fetchPath(session.baseUrl, MCP_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: MCP_ACCEPT },
      body: JSON.stringify(MCP_TOOLS_REQUEST),
    }),
  );
  files['discovery/mcp-tools.json'] = parseJsonBody(mcp.body.toString(TEXT_ENCODING));
  return files;
}

function metaFile(root: string, build: BuildOutput): Files {
  return {
    'meta.json': jsonText({
      schema: META_SCHEMA_VERSION,
      commit: gitText(['rev-parse', 'HEAD'], { cwd: root }),
      buildId: build.buildId,
      node: process.version,
    }),
  };
}

export async function collectSnapshot(root: string): Promise<Files> {
  const build = readBuildOutput(root);
  const session = await startServer(root);
  try {
    return {
      ...metaFile(root, build),
      ...buildFiles(build),
      ...repoFilesAndCounts(root, build),
      ...(await htmlFiles(session, root, build)),
      ...(await headerFiles(session, build.buildId)),
      ...(await discoveryFiles(session)),
    };
  } finally {
    await session.stop();
  }
}

export async function captureBaseline(options: CaptureOptions): Promise<number> {
  const snapshot = await collectSnapshot(options.root);
  writeSnapshot(resolve(options.root, options.out), snapshot);
  return Object.keys(snapshot).length;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: { out: { type: 'string', default: join(DEFAULT_CAPTURE_DIR, 'base') } },
  });
  const count = await captureBaseline({ root: process.cwd(), out: values.out });
  process.stdout.write(`baseline:capture wrote ${count} files to ${values.out}\n`);
  return 0;
}

if (isMain(import.meta.url)) {
  process.exitCode = await main();
}
