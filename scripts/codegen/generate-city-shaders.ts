import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRAGMENT, VERTEX } from '@/features/home/github/engine/shaders.source';
import { isMain } from '../lib/is-main.ts';
import { minifyGlsl } from './minify-glsl.ts';
import { REGENERATE_COMMAND } from './regenerate.ts';

export const SHADERS_PATH = 'features/home/github/engine/shaders.ts';

const CHECK_FLAG = '--check';
const FAILURE_EXIT_CODE = 1;

function renderShaders(): string {
  const [vertex, fragment] = minifyGlsl([VERTEX, FRAGMENT]);
  return `export const VERTEX = \`${vertex}\`;\nexport const FRAGMENT = \`${fragment}\`;\n`;
}

if (isMain(import.meta.url)) {
  const path = join(import.meta.dirname, '../..', SHADERS_PATH);
  if (!process.argv.includes(CHECK_FLAG)) {
    writeFileSync(path, renderShaders());
  } else if (readFileSync(path, 'utf8') !== renderShaders()) {
    console.error(`${SHADERS_PATH} is stale: run \`${REGENERATE_COMMAND}\` and commit the result`);
    process.exit(FAILURE_EXIT_CODE);
  }
}
