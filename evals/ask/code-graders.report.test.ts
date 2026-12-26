import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WORD_LIMITS } from '@/evals/ask/corpus';

import * as judgeModule from '@/evals/ask/judge';
import * as publisher from '@/evals/ask/redis-publish';

describe('runEvaluation code grades and interval', () => {
  const originalCwd = process.cwd();
  const originalArgv = process.argv;
  let outDir: string;

  beforeEach(() => {
    outDir = mkdtempSync(path.join(tmpdir(), 'ask-eval-code-grades-'));
    process.chdir(outDir);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    process.argv = originalArgv;
    vi.restoreAllMocks();
  });

  it('records and prints both, and of the failed code grades only a stated word limit changes the verdict', async () => {
    const ids = ['fact-ai-direction', 'fact-pt-current-employer', 'intent-why-hire-en'];
    process.argv = [...originalArgv.slice(0, 2), '--only', ids.join(',')];
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const verdict = { reason: 'synthetic', inputTokens: 500, outputTokens: 20 };
    vi.spyOn(judgeModule, 'judge')
      .mockResolvedValue({ ...verdict, pass: true })
      .mockResolvedValueOnce({ ...verdict, pass: false });
    vi.spyOn(publisher, 'publishWithCredentials').mockResolvedValue({ published: false });
    const answers = [
      'He is taking the work of the platform to AI and he ships it.',
      'He works for the company and he is the engineer of the platform.',
      'the '.repeat(WORD_LIMITS.firstAnswer.caseCeiling + 1),
    ];
    let call = 0;
    const post = vi.fn(async () => new Response(answers[call++]));

    const { runEvaluation } = await import('@/evals/ask/run-evaluation');
    await runEvaluation({
      env: { NODE_ENV: 'test', AI_GATEWAY_API_KEY: 'test-key' },
      post,
      sleep: async () => undefined,
    });

    const result = JSON.parse(
      readFileSync(path.join(outDir, 'ask-eval-result.filtered.json'), 'utf8'),
    );
    expect(result.correctness).toEqual({
      passed: 1,
      total: 3,
      rate: 0.3333,
      interval95: { low: 0.0615, high: 0.7923 },
    });
    expect(result.items).toMatchObject([
      { id: ids[0], pass: false, codeGrades: { failed: [] } },
      { id: ids[1], pass: true, codeGrades: { failed: ['language'] } },
      { id: ids[2], pass: false, codeGrades: { failed: ['wordCeiling'] } },
    ]);
    const printed = log.mock.calls.map((args) => String(args[0])).join('\n');
    expect(printed).toContain('correctness 95% CI  6.2% to 79.2% (Wilson, 3 measured)');
    expect(printed).toContain(
      'code grades         1/3 pass every check (only a word limit the item states can fail it)',
    );
    expect(printed).toContain(`language          1 failed (${ids[1]})`);
    expect(printed).toContain('linkCount         0 failed\n');
  });
});
