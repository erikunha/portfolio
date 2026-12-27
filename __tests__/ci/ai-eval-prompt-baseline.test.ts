import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { finishWith, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { AI_EVAL_PROMPT_BASELINE } from '@/scripts/ci/ai-eval-inputs';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));

const gatewayFetch = vi.fn<typeof fetch>();

let logs: LogSpy;

beforeEach(async () => {
  vi.stubEnv('ASK_ENABLED', 'true');
  vi.stubEnv('AI_GATEWAY_API_KEY', 'fake-gateway-key');
  redis.recover();
  await redis.flushall();
  logs = spyOnLog();
  gatewayFetch.mockReset();
  gatewayFetch.mockImplementation(async () => {
    const parts = [
      ...textChunks('answer'),
      finishWith('stop', 'stop', { inputTokens: 10, outputTokens: 1 }),
    ];
    return new Response(parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join(''), {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });
  vi.stubGlobal('fetch', gatewayFetch);
});

afterEach(() => {
  logs.restore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the prompt the eval hash reads', () => {
  it.each(Object.values(SITE_LOCALE))(
    'is the system message the route sends for %s',
    async (locale) => {
      const { POST } = await import('@/app/api/ask/route');
      const res = await POST(askRequest({ question: 'Who is Erik?', locale }));
      await readBody(res);
      const { prompt } = JSON.parse(String(gatewayFetch.mock.calls[0]?.[1]?.body)) as {
        prompt: { role: string; content: unknown }[];
      };
      expect(prompt.filter((message) => message.role === 'system').map((m) => m.content)).toEqual([
        readFileSync(join(process.cwd(), AI_EVAL_PROMPT_BASELINE), 'utf8'),
      ]);
    },
  );

  it('is the only prompt the prompt module offers', async () => {
    const module = await import('@/features/ask/server/system-prompt');
    expect(Object.keys(module).sort()).toEqual(['PROMPT_VERSION', 'SYSTEM_TEXT']);
  });
});
