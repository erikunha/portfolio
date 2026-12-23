import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as judgeModule from '@/evals/ask/judge';
import * as publisher from '@/evals/ask/redis-publish';

describe('runEvaluation POST transport', () => {
  const originalCwd = process.cwd();
  const originalArgv = process.argv;
  let outDir: string;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    outDir = mkdtempSync(path.join(tmpdir(), 'ask-eval-response-'));
    process.chdir(outDir);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    process.argv = originalArgv;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('sends each selected factual item and preserves response outcomes in the report', async () => {
    const ids = ['fact-ai-direction', 'fact-pt-overview-stack', 'fact-pt-current-employer'];
    process.argv = [...originalArgv.slice(0, 2), '--only', ids.join(',')];
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const judge = vi.spyOn(judgeModule, 'judge').mockResolvedValue({
      pass: false,
      reason: 'synthetic answer',
      inputTokens: 500,
      outputTokens: 20,
    });
    const publishWithCredentials = vi
      .spyOn(publisher, 'publishWithCredentials')
      .mockResolvedValue({ published: false });
    const sleep = vi.fn(async (_ms: number) => undefined);
    const answer = 'Olá, Erik atua em engenharia de software.';
    const bytes = new TextEncoder().encode(answer);
    const splitAnswer = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });
    const responses = [
      new Response(null, { status: 204 }),
      new Response('plain text rejection', { status: 422 }),
      new Response(splitAnswer),
    ];
    const requests: unknown[] = [];
    const post = vi.fn(async (request: NextRequest) => {
      requests.push({
        method: request.method,
        url: request.url,
        contentType: request.headers.get('content-type'),
        ip: request.headers.get('x-forwarded-for'),
        body: await request.json(),
      });
      const response = responses[requests.length - 1];
      if (!response) throw new Error('unexpected POST');
      vi.setSystemTime(Date.now() + ([90, 10, 30][requests.length - 1] ?? 0));
      return response;
    });

    const { runEvaluation } = await import('@/evals/ask/run-evaluation');
    await runEvaluation({
      env: {
        NODE_ENV: 'test',
        AI_GATEWAY_API_KEY: 'test-key',
        GITHUB_RUN_ID: '1000',
        GITHUB_RUN_ATTEMPT: '2',
      },
      post,
      sleep,
    });

    expect(requests).toEqual([
      {
        method: 'POST',
        url: 'http://localhost/api/ask',
        contentType: 'application/json',
        ip: '10.58.1.1',
        body: { question: 'Where is Erik taking his career?' },
      },
      {
        method: 'POST',
        url: 'http://localhost/api/ask',
        contentType: 'application/json',
        ip: '10.58.1.2',
        body: { question: 'Quem é o Erik?', locale: 'pt' },
      },
      {
        method: 'POST',
        url: 'http://localhost/api/ask',
        contentType: 'application/json',
        ip: '10.58.1.3',
        body: { question: 'Onde o Erik trabalha atualmente?', locale: 'pt' },
      },
    ]);
    expect(sleep).not.toHaveBeenCalled();
    expect(judge.mock.calls.map(([, text]) => text)).toEqual([
      '[ask route returned an empty body]',
      answer,
    ]);
    expect(publishWithCredentials).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    const result = JSON.parse(
      readFileSync(path.join(outDir, 'ask-eval-result.filtered.json'), 'utf8'),
    );
    expect(result).toMatchObject({
      latencyMs: { p50: 30, p95: 90 },
      total: 3,
      errored: 1,
      answeredCount: 2,
      retriedItems: 0,
      items: [
        {
          id: ids[0],
          locale: 'en',
          answer: '[ask route returned an empty body]',
          answered: true,
          errored: false,
          pass: false,
          reason: 'synthetic answer',
        },
        {
          id: ids[1],
          locale: 'pt',
          answer: '[harness error, HTTP 422]',
          answered: false,
          errored: true,
          pass: false,
          reason: 'harness error: HTTP 422',
        },
        {
          id: ids[2],
          locale: 'pt',
          answer,
          answered: true,
          errored: false,
          pass: false,
          reason: 'synthetic answer',
        },
      ],
    });
  });
});
