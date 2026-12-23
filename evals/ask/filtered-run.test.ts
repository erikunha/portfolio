// @vitest-environment node

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVAL_RUN_TIMEOUT_MS, runWithTestClock } from '@/__tests__/helpers/run-evaluation';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import { ASK_EVAL_CORPUS } from '@/evals/ask/corpus';
import { judgeCostUsdFrom } from '@/evals/ask/cost';

const CORPUS_ID = 'fact-ai-direction';
const GOLD_ID = 'cal-crit-ai-direction-core-wording';
const REPEATS = 3;
const REASON = 'double';
const RESULTS_DIR = 'ask-eval-results';
const RESULT_FILE = 'ask-eval-result.json';
const FILTERED_RESULT_FILE = 'ask-eval-result.filtered.json';
const EXIT_FAILURE = 1;
const SUMMARY = 'ask-eval summary';
const NOTICE = 'FILTERED RUN (2 ids): gates not evaluated';

import { installEvaluationModels } from '@/__tests__/helpers/evaluation-models';

let models: ReturnType<typeof installEvaluationModels>;
const publishMock = vi.hoisted(() => vi.fn());
vi.mock('@/evals/ask/redis-publish', () => ({ publishWithCredentials: publishMock }));

type Result = {
  filter?: string[];
  filtered?: boolean;
  total: number;
  judgeCostUsd: number;
  costEstimateUsd: number;
  featureCostUsd: number;
  gates: { passed: boolean };
  calibration: { total: number; cases: Array<Record<string, unknown> & { id: string }> };
  items: Array<Record<string, unknown> & { id: string }>;
  judgeStability?: {
    corpus: { items: number } | null;
    calibration: { items: number };
  };
};

function installDoubles(opts: { judgeFails?: boolean } = {}): void {
  models = installEvaluationModels('Erik is moving toward AI engineering.', (prompt) => {
    if (opts.judgeFails) throw new Error('gateway down');
    const gold = ASK_EVAL_CALIBRATION.find((c) =>
      prompt.includes(`\n${c.canonicalAnswer}\n</answer-`),
    );
    return {
      text: JSON.stringify({ pass: gold ? gold.humanVerdict : true, reason: REASON }),
      usage: {
        inputTokens: 500,
        outputTokens: 20,
        inputTokenDetails: { noCacheTokens: 200, cacheReadTokens: 200, cacheWriteTokens: 100 },
      },
    };
  });
}

describe('pnpm ask:eval --only', { timeout: EVAL_RUN_TIMEOUT_MS }, () => {
  const originalCwd = process.cwd();
  const originalArgv = process.argv;
  let outDir: string;
  const logs: string[] = [];
  let exitMock: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    publishMock.mockReset();
    publishMock.mockResolvedValue({ published: true });
    installDoubles();
    outDir = mkdtempSync(path.join(tmpdir(), 'ask-eval-only-'));
    process.chdir(outDir);
    vi.stubEnv('AI_GATEWAY_API_KEY', 'test-key');
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('EVAL_PUBLISH', '1');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.invalid');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    logs.length = 0;
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logs.push(args.join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logs.push(args.join(' '));
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    exitMock = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    process.argv = originalArgv;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  async function run(
    args: string[],
    done: string,
    sleep = vi.fn(async (_ms: number) => undefined),
  ): Promise<Result> {
    process.argv = [...originalArgv, ...args];
    await runWithTestClock(sleep);
    expect(logs.join('\n')).toContain(done);
    const file = args.includes('--only') ? FILTERED_RESULT_FILE : RESULT_FILE;
    return JSON.parse(readFileSync(path.join(outDir, file), 'utf8'));
  }

  it('runs only the listed corpus and gold ids and says the gates were not evaluated', async () => {
    const result = await run(
      ['--only', `${CORPUS_ID},${GOLD_ID}`, '--judge-repeats', String(REPEATS)],
      SUMMARY,
    );

    expect(result.filter).toEqual([CORPUS_ID, GOLD_ID]);
    expect(result.items.map((i) => i.id)).toEqual([CORPUS_ID]);
    expect(result.calibration.cases.map((c) => c.id)).toEqual([GOLD_ID]);
    expect(models.judge.doGenerateCalls).toHaveLength(2 * REPEATS);
    expect(models.feature.doStreamCalls).toHaveLength(1);
    expect(result.judgeStability?.corpus?.items).toBe(1);
    expect(result.judgeStability?.calibration.items).toBe(1);
    expect(result.gates.passed, 'a subset is never read as a green gate').toBe(false);

    const report = logs.join('\n');
    expect(report.split(NOTICE)).toHaveLength(3);
    expect(report).not.toContain('GATE PASSED');
    expect(report).not.toContain('GATE FAILED');
    expect(report).not.toContain('CALIBRATION GATE FAILED');
    expect(exitMock).not.toHaveBeenCalledWith(EXIT_FAILURE);
  });

  it('never publishes, even with EVAL_PUBLISH=1 and credentials', async () => {
    await run(['--only', CORPUS_ID], SUMMARY);
    expect(publishMock).not.toHaveBeenCalled();
  });

  it('reports a failed write even when all grading gates pass', async () => {
    publishMock.mockResolvedValueOnce({ published: false, error: 'store unavailable' });
    const result = await run([], 'CALIBRATION PASSED');
    expect(result.gates.passed).toBe(true);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('the aggregate was not published: store unavailable'),
    );
    expect(logs.join('\n')).not.toContain('published aggregate → redis');
    expect(exitMock).toHaveBeenCalledWith(EXIT_FAILURE);
  });

  it('bills every judge repeat including cached input for calibration and answers', async () => {
    const result = await run(
      ['--only', `${CORPUS_ID},${GOLD_ID}`, '--judge-repeats', String(REPEATS)],
      SUMMARY,
    );
    const calls = 2 * REPEATS;
    const judgeCost = judgeCostUsdFrom(500 * calls, 20 * calls, {
      cacheReadTokens: 200 * calls,
      cacheWriteTokens: 100 * calls,
    });
    expect(result.judgeCostUsd).toBe(Number(judgeCost.toFixed(4)));
    expect(result.costEstimateUsd).toBeCloseTo(result.featureCostUsd + result.judgeCostUsd, 3);
    expect(logs.join('\n')).toContain(
      '1 gold cases → judge anthropic/claude-sonnet-4-6 (3 judge repeats per case)',
    );
    expect(logs.join('\n')).not.toContain('CALIBRATION PASSED');
  });

  it('still publishes on a default run, so the filtered check above is not vacuous', async () => {
    await run([], 'GATE PASSED');
    expect(publishMock).toHaveBeenCalledTimes(1);
    expect(logs.join('\n')).toContain('published aggregate → redis ask:eval:latest');
    expect(console.error).not.toHaveBeenCalledWith('\nnull');
  });

  it('runs a corpus-only and a gold-only subset', async () => {
    const corpusOnly = await run(['--only', CORPUS_ID], SUMMARY);
    expect(corpusOnly.calibration.total).toBe(0);
    expect(corpusOnly.items).toHaveLength(1);
    expect(models.judge.doGenerateCalls).toHaveLength(1);
  });

  it('runs a gold-only subset with an empty graded list', async () => {
    const goldOnly = await run(['--only', GOLD_ID], SUMMARY);
    expect(goldOnly.items).toEqual([]);
    expect(goldOnly.calibration.cases.map((c) => c.id)).toEqual([GOLD_ID]);
    expect(models.feature.doStreamCalls).toHaveLength(0);
    expect(models.judge.doGenerateCalls).toHaveLength(1);
    expect(logs.join('\n')).toContain('FILTERED RUN (1 ids)');
    expect(exitMock).not.toHaveBeenCalledWith(EXIT_FAILURE);
  });

  it('marks a filtered result as not evaluated beside gates, and a default one not at all', async () => {
    const filteredResult = await run(['--only', CORPUS_ID], SUMMARY);
    expect(filteredResult.filtered).toBe(true);
    expect(filteredResult.filter).toEqual([CORPUS_ID]);

    logs.length = 0;
    const full = await run([], 'GATE PASSED');
    expect(full).not.toHaveProperty('filtered');
  });

  it('keeps the last full result when a filtered run follows it', async () => {
    const full = await run([], 'GATE PASSED');
    const before = readFileSync(path.join(outDir, RESULT_FILE), 'utf8');
    expect(JSON.parse(before)).toEqual(full);

    logs.length = 0;
    await run(['--only', CORPUS_ID], SUMMARY);

    expect(readFileSync(path.join(outDir, RESULT_FILE), 'utf8')).toBe(before);
    expect(readdirSync(outDir)).toContain(FILTERED_RESULT_FILE);
    expect(readdirSync(path.join(outDir, RESULTS_DIR))).toHaveLength(2);
  });

  it('writes a filtered run to the filtered file and never to the full one', async () => {
    await run(['--only', CORPUS_ID], SUMMARY);
    expect(readdirSync(outDir)).not.toContain(RESULT_FILE);
    expect(logs.join('\n')).toContain(FILTERED_RESULT_FILE);
  });

  it('exits 1 when a selected item errored, because nothing was measured', async () => {
    installDoubles({ judgeFails: true });
    const sleep = vi.fn(async (_ms: number) => undefined);
    await run(['--only', `${CORPUS_ID},${GOLD_ID}`], SUMMARY, sleep);
    expect(sleep.mock.calls).toEqual([[1000], [2000], [1000], [2000]]);
    expect(exitMock).toHaveBeenCalledWith(EXIT_FAILURE);
  });

  it('adds no filter key to a default run', async () => {
    const result = await run([], 'GATE PASSED');
    expect(result).not.toHaveProperty('filter');
    expect(result.calibration.total).toBe(ASK_EVAL_CALIBRATION.length);
    expect(result.total).toBe(ASK_EVAL_CORPUS.length);
  });

  it('keeps a timestamped copy of the result under a gitignored folder', async () => {
    const result = await run([], 'GATE PASSED');
    const copies = readdirSync(path.join(outDir, RESULTS_DIR));
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/);
    const copy = readFileSync(path.join(outDir, RESULTS_DIR, copies[0] ?? ''), 'utf8');
    expect(JSON.parse(copy)).toEqual(result);
  });

  it('stores every repeat reason beside the verdicts when k is above 1, and nothing at k=1', async () => {
    const withRepeats = await run(
      ['--only', `${CORPUS_ID},${GOLD_ID}`, '--judge-repeats', String(REPEATS)],
      SUMMARY,
    );
    expect(withRepeats.items[0]?.judgeRepeatReasons).toEqual(Array(REPEATS).fill(REASON));
    expect(withRepeats.calibration.cases[0]?.repeatReasons).toEqual(Array(REPEATS).fill(REASON));

    logs.length = 0;
    const single = await run(['--only', `${CORPUS_ID},${GOLD_ID}`], SUMMARY);
    expect(single.items[0]).not.toHaveProperty('judgeRepeatReasons');
    expect(single.calibration.cases[0]).not.toHaveProperty('repeatReasons');
  });
});

describe('ask-eval command line, --only', { timeout: EVAL_RUN_TIMEOUT_MS }, () => {
  const ROOT = path.resolve(__dirname, '../..');
  const TSX = path.join(ROOT, 'node_modules', '.bin', 'tsx');
  const CLI_TIMEOUT_MS = 90_000;

  function runCli(args: string[]) {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TSX_TSCONFIG_PATH: 'scripts/eval/tsconfig.eval.json',
    };
    for (const name of ['AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN', 'CI', 'EVAL_PUBLISH']) {
      delete env[name];
    }
    return spawnSync(TSX, ['evals/ask/runner.ts', ...args], {
      cwd: ROOT,
      env,
      encoding: 'utf8',
      timeout: CLI_TIMEOUT_MS,
    });
  }

  it(
    'exits 1 and names an unknown id before any model call',
    () => {
      const out = runCli(['--only', 'fact-ai-direction,not-a-real-id']);
      expect(out.status).toBe(1);
      expect(out.stderr).toContain('unknown id(s): not-a-real-id');
    },
    CLI_TIMEOUT_MS,
  );

  it(
    'exits 1 on --only with no ids',
    () => {
      const out = runCli(['--only']);
      expect(out.status).toBe(1);
      expect(out.stderr).toContain('--only needs at least one id');
    },
    CLI_TIMEOUT_MS,
  );
});
