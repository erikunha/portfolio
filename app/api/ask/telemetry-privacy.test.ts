import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishWith, streamingModel, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { installFetch } from '@/tests/support/fetch';

const QUESTION = 'Which zebra-striped-quokka framework does Erik prefer?';
const ANSWER = 'Erik prefers the purple-walrus-ledger approach.';

const model = streamingModel([
  { type: 'stream-start', warnings: [] },
  ...textChunks(ANSWER),
  finishWith('stop', 'stop', { inputTokens: 10, outputTokens: 8 }),
]);

vi.mock('@/features/ask/server/model', () => ({ ASK_MODEL: model }));

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(redis),
}));

type TelemetryGlobal = typeof globalThis & {
  AI_SDK_TELEMETRY_INTEGRATIONS?: unknown[];
};

const captured: unknown[] = [];

function capturingIntegration() {
  const record = (event: unknown): void => {
    captured.push(JSON.parse(JSON.stringify(event ?? null)));
  };
  return {
    onStart: record,
    onStepStart: record,
    onLanguageModelCallStart: record,
    onLanguageModelCallEnd: record,
    onStepEnd: record,
    onEnd: record,
    onError: record,
  };
}

async function runAskAndCapture(): Promise<string> {
  const { preflightAsk } = await import('@/features/ask/server/preflight');
  const preflight = await preflightAsk(
    askRequest(
      { question: QUESTION, locale: 'en' },
      { headers: { 'x-forwarded-for': '127.0.0.1' } },
    ),
  );
  expect(preflight.ok).toBe(true);
  if (!preflight.ok) throw new Error('Expected ask preflight to succeed');
  const { registerTelemetry } = await import('ai');
  registerTelemetry(capturingIntegration() as never);
  const { createAskStream } = await import('@/features/ask/server/stream');
  const stream = createAskStream(preflight.context);
  const body = await readBody(new Response(stream.readable));
  await stream.settle();
  expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  return body;
}

describe('/api/ask telemetry privacy', () => {
  beforeEach(async () => {
    for (const key of [
      'UPSTASH_REDIS_REST_URL',
      'UPSTASH_REDIS_REST_TOKEN',
      'RESEND_API_KEY',
      'PSI_API_KEY',
      'CRON_SECRET',
      'DEPLOY_SALT',
    ]) {
      vi.stubEnv(key, '');
    }
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('AI_GATEWAY_API_KEY', 'fake-gateway-key');
    redis.recover();
    await redis.flushall();
    installFetch(() => {
      throw new Error('Unexpected fetch in telemetry privacy test');
    });
    captured.length = 0;
    (globalThis as TelemetryGlobal).AI_SDK_TELEMETRY_INTEGRATIONS = [];
  });

  afterEach(() => {
    delete (globalThis as TelemetryGlobal).AI_SDK_TELEMETRY_INTEGRATIONS;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('delivers lifecycle events to a registered integration', async () => {
    const body = await runAskAndCapture();
    expect(body).toBe(ANSWER);
    expect(captured.length).toBeGreaterThan(0);
  });

  it('never delivers the question or the answer text to a registered integration', async () => {
    await runAskAndCapture();
    const serialized = JSON.stringify(captured);
    expect(serialized, 'question text leaked into a telemetry event').not.toContain(
      'zebra-striped-quokka',
    );
    expect(serialized, 'answer text leaked into a telemetry event').not.toContain(
      'purple-walrus-ledger',
    );
  });

  it('names the call with the ask function id so traces are attributable', async () => {
    await runAskAndCapture();
    expect(JSON.stringify(captured)).toContain('"functionId":"ask"');
  });
});
