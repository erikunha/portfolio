import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PrerenderManifest } from './route-table';

export interface BuildOutput {
  appPaths: Record<string, string>;
  prerender: PrerenderManifest;
}

const NEXT_DIR = '.next';
const BUILD_ID_FILE = 'BUILD_ID';
const APP_PATHS_FILE = 'app-path-routes-manifest.json';
const PRERENDER_FILE = 'prerender-manifest.json';
const TEXT_ENCODING = 'utf8';

function readJson<T>(root: string, file: string): T {
  const path = join(root, NEXT_DIR, file);
  if (!existsSync(path)) {
    throw new Error(
      `${path} does not exist. Run \`pnpm build\` first, a missing build never reads as a pass.`,
    );
  }
  return JSON.parse(readFileSync(path, TEXT_ENCODING)) as T;
}

export function readBuildOutput(root: string): BuildOutput {
  const buildIdPath = join(root, NEXT_DIR, BUILD_ID_FILE);
  if (!existsSync(buildIdPath)) {
    throw new Error(
      `${buildIdPath} does not exist. Run \`pnpm build\` first, a missing build never reads as a pass.`,
    );
  }
  return {
    appPaths: readJson<Record<string, string>>(root, APP_PATHS_FILE),
    prerender: readJson<BuildOutput['prerender']>(root, PRERENDER_FILE),
  };
}
