import { readFileSync } from 'node:fs';
import path from 'node:path';
import { listE2eSpecs } from '@/__tests__/helpers/e2e-specs';

const REPO_ROOT = path.resolve(__dirname, '../..');
const TESTS_PREFIX = 'tests/';

export interface E2eSpec {
  file: string;
  key: string;
  source: string;
}

export function readE2eSpecs(root: string = REPO_ROOT): E2eSpec[] {
  return listE2eSpecs(root).map((file) => ({
    file,
    key: file.slice(TESTS_PREFIX.length),
    // behavioral-test-allow: the property is a source-level one in Playwright specs, which only run in a browser project and have no runtime behaviour to exercise here
    source: readFileSync(path.join(root, file), 'utf8'),
  }));
}
