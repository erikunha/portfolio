import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { aiEvalHash, aiEvalInputFiles } from '../ci/ai-eval-hash.ts';
import { AI_PATHS } from '../ci/detect-changes-paths.ts';
import { importClosure } from '../lib/import-closure.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const EDIT = '\nexport const SCRATCH_EDIT = 1;\n';
const REPOSITORY = process.cwd();

const ANSWER_OR_VERDICT_INPUTS: readonly (readonly [string, string])[] = [
  ['the prompt', 'features/ask/server/system-prompt.ts'],
  ['a fact', 'content/ask-facts.ts'],
  ['the model settings', 'features/ask/server/model.ts'],
  ['the answer limits', 'features/ask/wire/limits.ts'],
  ['the answer stream', 'features/ask/server/stream-answer.ts'],
  ['the stall limit of the stream', 'content/shell-limits.ts'],
  ['the output guard', 'features/ask/server/output-guard.ts'],
  ['the route', 'app/api/ask/route.ts'],
  ['the corpus', 'evals/ask/corpus.ts'],
  ['the calibration corpus', 'evals/ask/calibration-corpus.ts'],
  ['the judge', 'evals/ask/judge.ts'],
  ['the code graders', 'evals/ask/code-graders.ts'],
  ['the claims the graders refuse', 'evals/ask/retired-claims.ts'],
  ['the runner', 'evals/ask/runner.ts'],
  ['the workflow', '.github/workflows/ai-eval.yml'],
  ['the compiler settings the run inherits', 'tsconfig.json'],
  ['the Node version of the run', '.nvmrc'],
  ['the compiler settings of the run', 'scripts/eval/tsconfig.eval.json'],
  ['the module the run puts in place of server-only', 'scripts/eval/empty-module.ts'],
];

const NEVER_RUN_BY_THE_EVAL: readonly (readonly [string, string])[] = [
  ['the error page schema', 'content/errors.schema.ts'],
  ['the error page text', 'content/errors.ts'],
  ['the server error text', 'content/server-error-core.ts'],
  ['the error panel text', 'content/errors-client.ts'],
  ['the terminal text', 'content/shell-ui.ts'],
  ['the terminal states', 'content/shell-states.schema.ts'],
  ['the terminal client', 'features/ask/ui/InteractiveShell/turn-outcome.ts'],
  ['the MCP tools, which /api/ask does not call', 'lib/agent/mcp-tools.ts'],
];

const present = (file: string): boolean => {
  try {
    readFileSync(join(REPOSITORY, file));
    return true;
  } catch {
    return false;
  }
};

describe('the inputs that make the eval paid again', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  let copy = '';

  beforeAll(() => {
    copy = mkdtempSync(join(tmpdir(), 'ai-eval-pay-'));
    const files = new Set([
      ...aiEvalInputFiles({ root: REPOSITORY }),
      ...[...ANSWER_OR_VERDICT_INPUTS, ...NEVER_RUN_BY_THE_EVAL]
        .map(([, file]) => file)
        .filter(present),
    ]);
    for (const file of files) {
      mkdirSync(dirname(join(copy, file)), { recursive: true });
      copyFileSync(join(REPOSITORY, file), join(copy, file));
    }
    const env = inheritedEnvWithIsolatedGit();
    execFileSync('git', ['init', '-q'], { cwd: copy, env });
    execFileSync('git', ['add', '.'], { cwd: copy, env });
  }, SUBPROCESS_TEST_TIMEOUT_MS);

  afterAll(() => {
    rmSync(copy, { recursive: true, force: true });
  });

  function hashAfterEditing(file: string): { before: string; after: string } {
    const path = join(copy, file);
    const original = readFileSync(path, 'utf8');
    const before = aiEvalHash({ root: copy }).hash;
    writeFileSync(path, `${original}${EDIT}`);
    const after = aiEvalHash({ root: copy }).hash;
    writeFileSync(path, original);
    return { before, after };
  }

  it.each(ANSWER_OR_VERDICT_INPUTS)('pays again after an edit of %s', (_name, file) => {
    const { before, after } = hashAfterEditing(file);
    expect(after).not.toBe(before);
  });

  it.each(NEVER_RUN_BY_THE_EVAL)('does not pay after an edit of %s', (_name, file) => {
    const { before, after } = hashAfterEditing(file);
    expect(after).toBe(before);
  });

  function hashWithScripts(scripts: Record<string, string>): string {
    writeFileSync(join(copy, 'package.json'), JSON.stringify({ scripts }));
    return aiEvalHash({ root: copy }).hash;
  }

  it.each(['preask:eval', 'ask:eval', 'postask:eval'])(
    'pays again when the %s script changes',
    (name) => {
      const before = hashWithScripts({ [name]: 'tsx a.ts' });
      expect(hashWithScripts({ [name]: 'tsx a.ts --only x' })).not.toBe(before);
    },
  );

  it('does not pay when another script changes', () => {
    const before = hashWithScripts({ 'ask:eval': 'tsx a.ts', test: 'vitest' });
    expect(hashWithScripts({ 'ask:eval': 'tsx a.ts', test: 'vitest run' })).toBe(before);
  });

  it('pays for every module the runner imports', () => {
    const inputs = new Set(aiEvalInputFiles({ root: REPOSITORY }));
    const run = importClosure(['evals/ask/runner.ts'], REPOSITORY);
    expect(run).toContain('app/api/ask/route.ts');
    expect(run.filter((file) => !inputs.has(file))).toEqual([]);
  });

  it('pays only for files that also arm the ai jobs, so the workflow never skips an input', () => {
    const armed = (file: string) =>
      AI_PATHS.some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));
    expect(aiEvalInputFiles({ root: REPOSITORY }).filter((file) => !armed(file))).toEqual([]);
  });
});
