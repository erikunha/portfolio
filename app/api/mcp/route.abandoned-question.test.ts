import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  PROTOCOL_VERSION_META_KEY,
} from '@modelcontextprotocol/server';
import { MockLanguageModelV4 } from 'ai/test';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBudgetKey, getDailyBudgetKey } from '@/features/ask/server/budget';
import { type StreamPart, textChunks } from '@/features/ask/testing/ask-model';
import { ASK_URL } from '@/features/ask/testing/ask-route';
import { collectGarbage } from '@/tests/support/collect-garbage';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

const PROTOCOL = '2026-07-28';
const OPEN_TEXT = textChunks('partial answer. ').slice(0, -1);
const ABORT_REACHES_MODEL_WITHIN_MS = 1_000;

let logs: LogSpy;
let modelSignal: AbortSignal | undefined;

const upstream = new MockLanguageModelV4({
  doStream: async ({ abortSignal }) => {
    modelSignal = abortSignal;
    return {
      stream: new ReadableStream<StreamPart>({
        start(controller) {
          for (const chunk of OPEN_TEXT) controller.enqueue(chunk);
          abortSignal?.addEventListener('abort', () => controller.error(abortSignal.reason));
        },
      }),
    };
  },
});

function mcpQuestion(signal: AbortSignal): NextRequest {
  return new NextRequest('http://localhost:3000/api/mcp', {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': PROTOCOL,
      'mcp-method': 'tools/call',
      'mcp-name': 'ask_erik',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'ask_erik',
        arguments: { question: 'What is your primary stack?' },
        _meta: {
          [PROTOCOL_VERSION_META_KEY]: PROTOCOL,
          [CLIENT_CAPABILITIES_META_KEY]: {},
          [CLIENT_INFO_META_KEY]: { name: 'abandoned-question-test', version: '1' },
        },
      },
    }),
  });
}

async function leaveAfterTheFirstWords(client: AbortController): Promise<void> {
  await vi.waitFor(() => expect(modelSignal).toBeDefined());
  await collectGarbage();
  expect(modelSignal?.aborted).toBe(false);

  client.abort();

  await vi.waitFor(() => expect(modelSignal?.aborted).toBe(true), {
    timeout: ABORT_REACHES_MODEL_WITHIN_MS,
  });
}

describe('a visitor who leaves after the memory was collected still stops the model', () => {
  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.stubGlobal('AI_SDK_DEFAULT_PROVIDER', { languageModel: () => upstream });
    await redis.flushall();
    modelSignal = undefined;
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('through the MCP route', async () => {
    const client = new AbortController();
    const { POST } = await import('@/app/api/mcp/route');
    const served = POST(mcpQuestion(client.signal)).then((res) => res.text());

    await leaveAfterTheFirstWords(client);
    await served.catch(() => undefined);
  });

  it('through the MCP route while the budget is reserved, before the model is called', async () => {
    const client = new AbortController();
    const pipeline = redis.pipeline.bind(redis);
    const reserving = vi.spyOn(redis, 'pipeline').mockImplementation(() => {
      client.abort();
      return pipeline();
    });
    const { POST } = await import('@/app/api/mcp/route');

    await POST(mcpQuestion(client.signal))
      .then((res) => res.text())
      .catch(() => undefined);
    reserving.mockRestore();

    expect(client.signal.aborted).toBe(true);
    expect(modelSignal).toBeUndefined();
    await vi.waitFor(async () => {
      expect(await redis.get(getBudgetKey())).toBe(0);
      expect(await redis.get(getDailyBudgetKey())).toBe(0);
    });
  });

  it('through the ask route, whose body the platform never cancels', async () => {
    const client = new AbortController();
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(
      new NextRequest(ASK_URL, {
        method: 'POST',
        signal: client.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: 'Who is Erik?' }),
      }),
    );
    const served = res.text();

    await leaveAfterTheFirstWords(client);
    await served;
  });
});
