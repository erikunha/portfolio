import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetTelemetryRegistration } from '@/__tests__/helpers/telemetry-registration';
import type { AskContext } from '@/features/ask/server/preflight';
import { finishWith, textChunks } from '@/features/ask/testing/ask-model';
import { readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const QUESTION = 'Which zebra-striped-quokka framework does Erik prefer?';
const ANSWER = 'Erik prefers the purple-walrus-ledger approach.';
const LEGACY_FUNCTION_ID_ATTRIBUTE = 'ai.telemetry.functionId';
const LEGACY_USAGE_ATTRIBUTE = 'ai.usage.inputTokens';

type SpanRecord = { name: string; attributes: Record<string, unknown> };
type FakeSpan = Record<string, unknown>;
type SpanOptions = { attributes?: Record<string, unknown> };

const spans: SpanRecord[] = [];

function startRecordedSpan(name: string, options?: SpanOptions): FakeSpan {
  const record: SpanRecord = { name, attributes: { ...options?.attributes } };
  spans.push(record);
  const span: FakeSpan = {
    setAttribute(key: string, value: unknown) {
      record.attributes[key] = value;
      return span;
    },
    setAttributes(attributes: Record<string, unknown>) {
      Object.assign(record.attributes, attributes);
      return span;
    },
    addEvent: () => span,
    setStatus: () => span,
    updateName: () => span,
    recordException: () => undefined,
    end: () => undefined,
    isRecording: () => true,
    spanContext: () => ({ traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), traceFlags: 1 }),
  };
  return span;
}

const recordingTracer = {
  startSpan: (name: string, options?: SpanOptions) => startRecordedSpan(name, options),
  startActiveSpan: (name: string, ...rest: unknown[]) => {
    const callback = rest[rest.length - 1] as (span: FakeSpan) => unknown;
    const options = typeof rest[0] === 'object' ? (rest[0] as SpanOptions) : undefined;
    return callback(startRecordedSpan(name, options));
  },
};

vi.mock('langfuse-vercel', () => ({ LangfuseExporter: class {} }));

vi.mock('@vercel/otel', () => ({
  registerOTel: () => {
    const fromOtelPackage = createRequire(fileURLToPath(import.meta.resolve('@ai-sdk/otel')));
    const { trace } = fromOtelPackage('@opentelemetry/api') as {
      trace: { setGlobalTracerProvider: (provider: unknown) => boolean };
    };
    trace.setGlobalTracerProvider({ getTracer: () => recordingTracer });
  },
}));

const gatewayFetch = vi.fn<typeof fetch>();

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(redis),
}));

function gatewayResponse(): Response {
  const parts = [
    ...textChunks(ANSWER),
    finishWith('stop', 'stop', { inputTokens: 10, outputTokens: 8 }),
  ];
  return new Response(parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function context(): AskContext {
  return {
    requestId: 'req-spans',
    ipHash: 'hash',
    question: QUESTION,
    fullQuestion: QUESTION,
    answerLocale: 'en',
    reserved: 1512,
    budgetKey: 'ask:tokens:test',
    dailyKey: 'ask:daily:test',
    startedAt: Date.now(),
  };
}

async function askWithRegistration(): Promise<void> {
  const { registerLangfuseProcessor } = await import('@/features/ask/server/langfuse');
  await registerLangfuseProcessor();
  const { createAskStream } = await import('@/features/ask/server/stream');
  const askContext = context();
  await redis.set(askContext.budgetKey, askContext.reserved);
  await redis.set(askContext.dailyKey, askContext.reserved);
  const stream = createAskStream(askContext);
  const answer = await readBody(new Response(stream.readable));
  await stream.settle();
  expect(answer).toBe(ANSWER);
  expect(gatewayFetch).toHaveBeenCalledOnce();
  expect(spans.length).toBeGreaterThan(0);
}

describe('/api/ask spans through the registered OpenTelemetry integration', () => {
  beforeEach(async () => {
    vi.stubEnv('LANGFUSE_ENABLED', 'true');
    vi.stubEnv('AI_GATEWAY_API_KEY', 'fake-gateway-key');
    redis.recover();
    await redis.flushall();
    gatewayFetch.mockReset();
    gatewayFetch.mockRejectedValue(new Error('Unexpected fetch in telemetry spans test'));
    gatewayFetch.mockResolvedValueOnce(gatewayResponse());
    vi.stubGlobal('fetch', gatewayFetch);
    resetTelemetryRegistration();
    spans.length = 0;
  });

  afterEach(() => {
    resetTelemetryRegistration();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('emits spans carrying the legacy attributes the Langfuse exporter reads', async () => {
    await askWithRegistration();
    const withFunctionId = spans.filter(
      (span) => span.attributes[LEGACY_FUNCTION_ID_ATTRIBUTE] === 'ask',
    );
    expect(withFunctionId.length, 'no ask span reached the tracer').toBeGreaterThan(0);
    expect(spans.some((span) => LEGACY_USAGE_ATTRIBUTE in span.attributes)).toBe(true);
  });

  it('records no question or answer text on any span', async () => {
    await askWithRegistration();
    const serialized = JSON.stringify(spans);
    expect(serialized).not.toContain('zebra-striped-quokka');
    expect(serialized).not.toContain('purple-walrus-ledger');
  });
});
