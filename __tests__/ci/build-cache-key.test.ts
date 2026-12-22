import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { gitText } from '@/scripts/lib/git';

interface Step {
  uses?: string;
  with?: Record<string, string>;
}

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const BUILD_ROOTS = ['app', 'components', 'features', 'lib'];
const PRODUCT_MODULE = /\.(ts|tsx|mdx)$/;
const TEST_MODULE = /\.(test|spec|e2e)\.tsx?$|\/testing\//;
const ALIAS_FOLDER = /(?:from |import\()'@\/([\w-]+)\//g;
const TEST_ONLY_FOLDERS = ['__tests__', 'tests'];
const FILES_THE_BUILD_READS = [
  'next.config.ts',
  'postcss.config.mjs',
  'tsconfig.json',
  'mdx-components.tsx',
  'instrumentation.ts',
  'package.json',
  'vercel.json',
];

// behavioral-test-allow: the artifact under test IS ci.yml; the key a build cache restores from has no runtime surface in this repository.
const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
  jobs: Record<string, { steps: Step[] }>;
};

const cache = workflow.jobs.build?.steps.find((step) => step.with?.key?.startsWith('nextjs-'));
const key = cache?.with?.key ?? '';

function importedFolders(): string[] {
  const files = gitText(['ls-files', '--', ...BUILD_ROOTS])
    .split('\n')
    .filter((file) => PRODUCT_MODULE.test(file) && !TEST_MODULE.test(file));
  const folders = files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(ALIAS_FOLDER)].map((match) => match[1] ?? ''),
  );
  return [...new Set(folders)].filter((folder) => !TEST_ONLY_FOLDERS.includes(folder));
}

describe('the build cache of the CI build job', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('changes its key when any folder the site imports from changes', () => {
    const folders = [...new Set([...BUILD_ROOTS, 'public', ...importedFolders()])];
    expect(folders).toContain('content');
    expect(folders.filter((folder) => !key.includes(`'${folder}/**'`))).toEqual([]);
  });

  it('changes its key when a root file the build reads changes', () => {
    expect(FILES_THE_BUILD_READS.filter((file) => !key.includes(`'${file}'`))).toEqual([]);
  });

  it('restores only from a run with the same lockfile, patches and Node version', () => {
    const toolchain = "hashFiles('pnpm-lock.yaml', 'patches/**', '.nvmrc')";
    expect(key).toContain(toolchain);
    const restores = (cache?.with?.['restore-keys'] ?? '').trim().split('\n');
    expect(restores.filter((line) => !line.includes(toolchain))).toEqual([]);
  });

  it('keeps only the compiler cache, never the responses an earlier build fetched', () => {
    expect(cache?.with?.path).toBe('.next/cache/turbopack');
  });

  it('uploads the built site for the test jobs without the compiler cache', () => {
    const upload = workflow.jobs.build?.steps.find((step) => step.with?.name === 'next-build');
    expect(upload?.with?.path?.trim().split('\n')).toEqual(['.next/', '!.next/cache/**']);
  });
});
