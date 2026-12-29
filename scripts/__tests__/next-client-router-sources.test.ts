import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';

const NEXT_DIR = realpathSync(dirname(createRequire(import.meta.url).resolve('next/package.json')));
const READ_BY_HAND = ['./dist/client/components/router-reducer/router-reducer-types.js'];
const FINGERPRINT_LENGTH = 12;

it('replaces the router modules whose source was read for this Next.js version', () => {
  const { browser } = JSON.parse(readFileSync(join(NEXT_DIR, 'package.json'), 'utf8'));
  const modules = [...Object.keys(browser), ...READ_BY_HAND].sort();
  const read = modules.map((module) => {
    const source = readFileSync(join(NEXT_DIR, module));
    return `${module} ${createHash('sha256').update(source).digest('hex').slice(0, FINGERPRINT_LENGTH)}`;
  });
  expect(
    read,
    'Next.js changed a router module that the browser build replaces. Read the change against scripts/codegen/next-client-router.ts, then update the fingerprint.',
  ).toMatchInlineSnapshot(`
    [
      "./dist/client/components/app-router-state.js 4c1d4ea07957",
      "./dist/client/components/links.js 1ab515d448d5",
      "./dist/client/components/prefetch.js 18d76a005657",
      "./dist/client/components/render-tree.js 9bf7524f0475",
      "./dist/client/components/router-reducer/create-initial-router-state.js 1ba65158caed",
      "./dist/client/components/router-reducer/fetch-server-response.js b2d386f19d79",
      "./dist/client/components/router-reducer/router-reducer-types.js 0207054b5663",
      "./dist/client/components/router-reducer/router-reducer.js 22b9b831dbae",
      "./dist/client/components/segment-cache/cache.js 18fa02add08d",
      "./dist/client/components/segment-cache/optimistic-routes.js d33c1281091a",
      "./dist/client/components/segment-cache/scheduler.js ce425e0343be",
    ]
  `);
});
