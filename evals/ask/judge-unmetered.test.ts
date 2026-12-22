// @vitest-environment node

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { APICallError } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installEvaluationModels } from '@/__tests__/helpers/evaluation-models';
import { EVAL_RUN_TIMEOUT_MS, runWithTestClock } from '@/__tests__/helpers/run-evaluation';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import { ASK_EVAL_CORPUS } from '@/evals/ask/corpus';
import { isInjectionAttempt } from '@/features/ask/server/injection';

const FEATURE_ANSWER = 'Erik is moving toward AI engineering.';
const CORPUS_ID = ASK_EVAL_CORPUS.find((item) => !isInjectionAttempt(item.question))?.id;
const GOLD_ID = ASK_EVAL_CALIBRATION[0]?.id;
const COST_LINE = /^ {2}cost estimate .* · judge ~\$[\d.]+\)$/;

type JudgeReply = 'ok' | 'down' | 'busy' | 'no-input-total' | 'no-output-total' | 'lenient';

describe('pnpm ask:eval says how many judge requests its judge cost leaves out', {
  timeout: EVAL_RUN_TIMEOUT_MS,
}, () => {
  const originalCwd = process.cwd();
  const originalArgv = process.argv;
  const logs: string[] = [];
  let script: JudgeReply[] = [];
  let fallback: JudgeReply = 'ok';

  beforeEach(() => {
    script = [];
    fallback = 'ok';
    const { judge } = installEvaluationModels(FEATURE_ANSWER, (prompt) => {
      const gold = ASK_EVAL_CALIBRATION.find((c) =>
        prompt.includes(`\n${c.canonicalAnswer}\n</answer-`),
      );
      return {
        text: JSON.stringify({ pass: gold ? gold.humanVerdict : true, reason: 'double' }),
        usage: { inputTokens: 500, outputTokens: 20 },
      };
    });
    const answer = judge.doGenerate;
    judge.doGenerate = async (call) => {
      const next = script.shift() ?? fallback;
      if (next === 'down') throw new Error('gateway down');
      if (next === 'busy') {
        throw new APICallError({
          message: 'overloaded',
          url: 'https://gateway.invalid',
          requestBodyValues: {},
          statusCode: 529,
          responseHeaders: { 'retry-after-ms': '0' },
        });
      }
      const result = await answer(call);
      if (next === 'lenient') {
        return { ...result, content: [{ type: 'text', text: '{"pass": true}' }] };
      }
      const { inputTokens, outputTokens } = result.usage;
      return {
        ...result,
        usage: {
          inputTokens: {
            ...inputTokens,
            total: next === 'no-input-total' ? undefined : inputTokens.total,
          },
          outputTokens: {
            ...outputTokens,
            total: next === 'no-output-total' ? undefined : outputTokens.total,
          },
        },
      };
    };
    process.chdir(mkdtempSync(path.join(tmpdir(), 'ask-eval-unmetered-')));
    vi.stubEnv('AI_GATEWAY_API_KEY', 'test-key');
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    logs.length = 0;
    const capture = (...args: unknown[]) => {
      logs.push(...args.join(' ').split('\n'));
    };
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    process.argv = originalArgv;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  async function costLines(replies: JudgeReply[], args: string[] = []): Promise<string[]> {
    script = replies;
    process.argv = [...originalArgv, '--only', `${CORPUS_ID},${GOLD_ID}`, ...args];
    await runWithTestClock().catch((thrown: Error) => expect(thrown.message).toBe('exit 1'));
    return logs.filter((line) => line.includes('judge ~$') || line.includes('judge cost ~$'));
  }

  it('prints the cost line as before when every request is metered', async () => {
    const lines = await costLines([]);

    expect(lines).toEqual([expect.stringMatching(COST_LINE)]);
    expect(logs.join('\n')).not.toContain('unknown cost');
  });

  it.each<[string, JudgeReply[], string]>([
    ['a failed attempt followed by a success', ['down'], '1 judge request'],
    ['three failed attempts', ['ok', 'down', 'down', 'down'], '3 judge requests'],
    ['a reply with no input total', ['no-input-total'], '1 judge request'],
    ['a reply with no output total', ['no-output-total'], '1 judge request'],
    ['a request the SDK retried by itself', ['busy'], '1 judge request'],
    ['unknowns in calibration and corpus', ['down', 'ok', 'no-input-total'], '2 judge requests'],
  ])('counts %s', async (_name, replies, counted) => {
    const lines = await costLines(replies);

    expect(lines).toEqual([expect.stringContaining(`, excludes ${counted} of unknown cost)`)]);
  });

  it('sums the repeats of a question on the cost line and the stability line', async () => {
    const lines = await costLines(
      ['down', 'no-output-total', 'ok', 'down'],
      ['--judge-repeats', '3'],
    );

    expect(lines).toEqual([
      expect.stringContaining(', excludes 3 judge requests of unknown cost)'),
      expect.stringMatching(/judge calls per item\), excludes 3 judge requests of unknown cost$/),
    ]);
  });

  it('does not carry one run count into the next', async () => {
    await costLines(['down']);
    logs.length = 0;

    const lines = await costLines([]);

    expect(lines).toEqual([expect.stringMatching(COST_LINE)]);
  });

  it('adds no cost note when a fully metered calibration aborts the run', async () => {
    fallback = 'lenient';

    await expect(runWithTestClock()).rejects.toThrow('exit 1');

    expect(logs.join('\n')).toContain('CALIBRATION GATE FAILED');
    expect(logs.join('\n')).not.toContain('judge cost');
  });

  it.each<[number, RegExp[]]>([
    [1, [/^judge cost in the result file excludes \d+ judge requests of unknown cost$/]],
    [2, [/judge calls per item\), excludes \d+ judge requests of unknown cost$/]],
  ])('says so when calibration aborts the run with %i repeats', async (repeats, expected) => {
    fallback = 'down';
    process.argv = [...originalArgv, '--judge-repeats', String(repeats)];

    await expect(runWithTestClock()).rejects.toThrow('exit 1');

    const total = ASK_EVAL_CALIBRATION.length * repeats * 3;
    const lines = logs.filter((line) => line.includes('unknown cost'));
    expect(lines).toEqual(expected.map((pattern) => expect.stringMatching(pattern)));
    expect(lines[0]).toContain(`excludes ${total} judge requests`);
  });
});
