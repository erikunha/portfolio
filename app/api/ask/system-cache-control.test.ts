import * as ai from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>();
  return { ...actual, streamText: vi.fn(actual.streamText) };
});

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

const GATEWAY_REJECTED_STATUS = 400;

type WirePart = { type: string; text?: string };

type WireMessage = {
  role: string;
  content: string | WirePart[];
  providerOptions?: { anthropic?: { cacheControl?: { type?: string } } };
};

function textOf(content: WireMessage['content']): string {
  if (typeof content === 'string') return content;
  return content.map((part) => part.text ?? '').join('');
}

describe('/api/ask system prompt cache marker', () => {
  let logs: ReturnType<typeof spyOnLog>;
  const gatewayBodies: { prompt: WireMessage[] }[] = [];

  beforeEach(async () => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('AI_GATEWAY_API_KEY', 'test-gateway-key');
    redis.recover();
    await redis.flushall();
    logs = spyOnLog();
    gatewayBodies.length = 0;
    vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
      gatewayBodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ error: { message: 'rejected', type: 'test' } }), {
        status: GATEWAY_REJECTED_STATUS,
        headers: { 'content-type': 'application/json' },
      });
    });
  });

  afterEach(() => {
    logs.restore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('hands the system prompt to the SDK as instructions, never as a message', async () => {
    const stream = vi.mocked(ai.streamText);
    const { POST } = await import('@/app/api/ask/route');
    await readBody(await POST(askRequest({ question: 'What is your stack?' })));

    const options = stream.mock.calls[0]?.[0] as {
      instructions?: { role: string; content: string; providerOptions?: unknown };
      messages: { role: string }[];
      allowSystemInMessages?: boolean;
    };
    expect(options.instructions).toEqual({
      role: 'system',
      content: SYSTEM_TEXT,
      providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
    });
    expect(
      options.messages.map((m) => m.role),
      'the system prompt must ride in instructions, not in messages',
    ).toEqual(['user']);
    expect(options.allowSystemInMessages, 'the SDK system-message guard stays on').toBeUndefined();
  });

  it('still sends the ephemeral cache marker on the system block in the gateway request body', async () => {
    const { POST } = await import('@/app/api/ask/route');
    await readBody(await POST(askRequest({ question: 'What is your stack?' })));

    expect(gatewayBodies, 'the gateway received no request').not.toHaveLength(0);
    const prompt = gatewayBodies[0]?.prompt ?? [];
    const system = prompt.filter((message) => message.role === 'system');
    expect(system, 'exactly one system block reaches the provider request').toHaveLength(1);
    expect(textOf(system[0]?.content ?? '')).toBe(SYSTEM_TEXT);
    expect(
      system[0]?.providerOptions?.anthropic?.cacheControl?.type,
      'without cacheControl on the system block every request pays full input price',
    ).toBe('ephemeral');
    expect(
      prompt[0]?.role,
      'the system block leads the prompt so the cached prefix is stable',
    ).toBe('system');
  });
});
