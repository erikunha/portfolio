import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipBytes } from '../lib/gzip-size';
import type { FirstLoadRow, GlobalChunks } from './first-load';
import type { PrerenderManifest } from './route-table';

export interface BuildOutput {
  buildId: string;
  appPaths: Record<string, string>;
  prerender: PrerenderManifest & { notFoundRoutes?: unknown };
  routesManifest: Record<string, unknown>;
  firstLoad: FirstLoadRow[];
  global: GlobalChunks;
}

interface RouteStat {
  route: string;
  firstLoadUncompressedJsBytes?: number;
  firstLoadChunkPaths?: string[];
}

const NEXT_DIR = '.next';
const BUILD_ID_FILE = 'BUILD_ID';
const APP_PATHS_FILE = 'app-path-routes-manifest.json';
const PRERENDER_FILE = 'prerender-manifest.json';
const ROUTES_FILE = 'routes-manifest.json';
const ROUTE_STATS_FILE = 'diagnostics/route-bundle-stats.json';
const CHUNKS_DIR = 'static/chunks';
const JS_FILE = /\.js$/;
const TEXT_ENCODING = 'utf8';
export const ROUTES_MANIFEST_KEYS: readonly string[] = [
  'headers',
  'onMatchHeaders',
  'redirects',
  'rewrites',
  'rewriteHeaders',
];

function readJson<T>(root: string, file: string): T {
  const path = join(root, NEXT_DIR, file);
  if (!existsSync(path)) {
    throw new Error(
      `${path} does not exist. Run \`pnpm build\` first, a missing build never reads as a pass.`,
    );
  }
  return JSON.parse(readFileSync(path, TEXT_ENCODING)) as T;
}

function firstLoadRow(root: string, stat: RouteStat): FirstLoadRow {
  const chunks = (stat.firstLoadChunkPaths ?? []).filter((path) => JS_FILE.test(path));
  return {
    route: stat.route,
    chunks: chunks.length,
    uncompressedBytes: stat.firstLoadUncompressedJsBytes ?? 0,
    gzipBytes: chunks.reduce((sum, path) => sum + gzipBytes(join(root, path)), 0),
  };
}

function globalChunks(root: string): GlobalChunks {
  const dir = join(root, NEXT_DIR, CHUNKS_DIR);
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => JS_FILE.test(name)) : [];
  return {
    chunks: files.length,
    gzipBytes: files.reduce((sum, name) => sum + gzipBytes(join(dir, name)), 0),
  };
}

export function readBuildOutput(root: string): BuildOutput {
  const buildIdPath = join(root, NEXT_DIR, BUILD_ID_FILE);
  if (!existsSync(buildIdPath)) {
    throw new Error(
      `${buildIdPath} does not exist. Run \`pnpm build\` first, a missing build never reads as a pass.`,
    );
  }
  const stats = readJson<RouteStat[]>(root, ROUTE_STATS_FILE);
  return {
    buildId: readFileSync(buildIdPath, TEXT_ENCODING).trim(),
    appPaths: readJson<Record<string, string>>(root, APP_PATHS_FILE),
    prerender: readJson<BuildOutput['prerender']>(root, PRERENDER_FILE),
    routesManifest: readJson<Record<string, unknown>>(root, ROUTES_FILE),
    firstLoad: stats.map((stat) => firstLoadRow(root, stat)),
    global: globalChunks(root),
  };
}
