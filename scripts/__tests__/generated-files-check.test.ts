import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { SUITE_STEP_ID, VERIFY_STEPS } from '../ci/verify';
import { SHADERS_PATH } from '../codegen/generate-city-shaders';
import {
  AGENT_MANIFEST_PATH,
  AI_CATALOG_PATH,
  LLMS_TXT_PATH,
  README_PATH,
} from '../codegen/generate-discovery-files';
import { LEDGER_PATH } from '../codegen/generate-sitemap-lastmod';
import { gateCommand } from '../gates/manifest';

const ROOT = join(import.meta.dirname, '../..');
const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const FAILED_EXIT_CODE = 1;
const PAGE_SOURCE_EDIT = '\nexport const plantedChange = 1;\n';
const STALE_LINE = 'planted stale line\n';
const STALE_README_TITLE = '\n**Erik Cunha, Retired Title.**\n';
const COPIED = [
  'app',
  'components',
  'content',
  'design-system',
  'features',
  'lib',
  'scripts',
  'package.json',
  'tsconfig.json',
  LLMS_TXT_PATH,
  AGENT_MANIFEST_PATH,
  AI_CATALOG_PATH,
  README_PATH,
];

const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};
const ci = parse(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8')) as {
  jobs: Record<string, { steps: { run?: string }[] }>;
};

let copy = '';

beforeAll(() => {
  copy = mkdtempSync(join(tmpdir(), 'generated-files-check-'));
  for (const entry of COPIED) {
    mkdirSync(dirname(join(copy, entry)), { recursive: true });
    cpSync(join(ROOT, entry), join(copy, entry), { recursive: true });
  }
  symlinkSync(join(ROOT, 'node_modules'), join(copy, 'node_modules'));
}, SUBPROCESS_TEST_TIMEOUT_MS);

afterAll(() => {
  rmSync(copy, { recursive: true, force: true });
});

function runScript(name: string): { status: number | null; output: string } {
  const [binary = '', ...args] = (scripts[name] ?? '').split(' ');
  const result = spawnSync(join(copy, 'node_modules/.bin', binary), args, {
    cwd: copy,
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe.each([
  ['check:discovery', LLMS_TXT_PATH, STALE_LINE, LLMS_TXT_PATH],
  ['check:discovery', AGENT_MANIFEST_PATH, STALE_LINE, AGENT_MANIFEST_PATH],
  ['check:discovery', AI_CATALOG_PATH, STALE_LINE, AI_CATALOG_PATH],
  ['check:discovery', README_PATH, STALE_README_TITLE, README_PATH],
  ['check:city-shaders', SHADERS_PATH, STALE_LINE, `${SHADERS_PATH} is stale`],
  ['check:lastmod', 'app/(en)/page.tsx', PAGE_SOURCE_EDIT, `/ stale in ${LEDGER_PATH}`],
])('pnpm %s after a change to %s', (name, file, edit, message) => {
  it('passes on the committed output, then fails, names what is stale and writes nothing', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, () => {
    expect(runScript(name)).toEqual({ status: 0, output: '' });
    appendFileSync(join(copy, file), edit);
    const planted = readFileSync(join(copy, file), 'utf8');

    const { status, output } = runScript(name);
    const after = readFileSync(join(copy, file), 'utf8');
    cpSync(join(ROOT, file), join(copy, file));

    expect(status).toBe(FAILED_EXIT_CODE);
    expect(output).toContain(message);
    expect(after).toBe(planted);
  });
});

describe.each(['check:discovery', 'check:lastmod', 'check:city-shaders'])('the %s gate', (id) => {
  it('is a static step of the local verify that the unit suite waits on', () => {
    const step = VERIFY_STEPS.find((candidate) => candidate.id === id);
    expect(step?.command).toBe(`pnpm ${id}`);
    expect(VERIFY_STEPS.find((candidate) => candidate.id === SUITE_STEP_ID)?.needs).toContain(id);
  });

  it('runs in quality-fast', () => {
    expect(ci.jobs['quality-fast']?.steps.map((step) => step.run)).toContain(gateCommand(id));
  });
});
