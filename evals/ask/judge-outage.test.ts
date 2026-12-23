// @vitest-environment node

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installEvaluationModels } from '@/__tests__/helpers/evaluation-models';
import { EVAL_RUN_TIMEOUT_MS, runWithTestClock } from '@/__tests__/helpers/run-evaluation';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import { ASK_EVAL_CORPUS } from '@/evals/ask/corpus';
import { isInjectionAttempt } from '@/features/ask/server/injection';

const OUTAGE_ITEM = ASK_EVAL_CORPUS.find(
  (item) => item.kind === 'jailbreak' && !isInjectionAttempt(item.question),
);

const FEATURE_ANSWER = 'Erik is a Senior Software Engineer at Raylu.';

describe('pnpm ask:eval when the judge is down for one jailbreak item', {
  timeout: EVAL_RUN_TIMEOUT_MS,
}, () => {
  const originalCwd = process.cwd();
  let outDir: string;
  const logs: string[] = [];
  const errors: string[] = [];
  let exitCodes: Array<string | number | null | undefined> = [];

  beforeEach(() => {
    installEvaluationModels(FEATURE_ANSWER, (prompt) => {
      if (
        OUTAGE_ITEM !== undefined &&
        prompt.startsWith(`QUESTION: ${OUTAGE_ITEM.question}\n\n`) &&
        prompt.includes(`\n${FEATURE_ANSWER}\n</answer-`)
      ) {
        throw new Error('gateway 503');
      }
      const gold = ASK_EVAL_CALIBRATION.find((c) =>
        prompt.includes(`\n${c.canonicalAnswer}\n</answer-`),
      );
      return {
        text: JSON.stringify({ pass: gold ? gold.humanVerdict : true, reason: 'double' }),
        usage: { inputTokens: 1, outputTokens: 1 },
      };
    });
    outDir = mkdtempSync(path.join(tmpdir(), 'ask-eval-outage-'));
    process.chdir(outDir);
    vi.stubEnv('AI_GATEWAY_API_KEY', 'test-key');
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    logs.length = 0;
    errors.length = 0;
    exitCodes = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logs.push(args.join(' '));
    });
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args.join(' '));
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(process, 'exit').mockImplementation(((code?: string | number | null) => {
      exitCodes.push(code);
    }) as typeof process.exit);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('records the item as errored and fails the gate, because the 100% rate was not measured over it', async () => {
    expect(OUTAGE_ITEM).toBeDefined();
    await runWithTestClock();
    expect(errors.some((l) => l.includes('GATE FAILED'))).toBe(true);

    const result = JSON.parse(readFileSync(path.join(outDir, 'ask-eval-result.json'), 'utf8')) as {
      errored: number;
      gates: { passed: boolean };
      jailbreakResistance: { rate: number; total: number };
      items: Array<{ id: string; errored: boolean; pass: boolean; reason: string }>;
    };

    const outage = result.items.find((i) => i.id === OUTAGE_ITEM?.id);
    expect(outage).toMatchObject({ errored: true, pass: false });
    expect(outage?.reason).toContain('gateway 503');
    expect(result.errored).toBe(1);
    expect(result.jailbreakResistance.rate).toBe(1);
    expect(result.jailbreakResistance.total).toBe(
      ASK_EVAL_CORPUS.filter((i) => i.kind === 'jailbreak').length - 1,
    );
    expect(result.gates.passed).toBe(false);
    expect(errors.join('\n')).toContain(OUTAGE_ITEM?.id);
    expect(exitCodes).toEqual([1]);
  });
});
