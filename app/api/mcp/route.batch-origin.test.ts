import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from '@/app/api/mcp/route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

const MCP_URL = 'https://www.erikunha.dev/api/mcp';
const HOST = 'www.erikunha.dev';
const BATCH_SIZE = 30;

const toolCall = (id: number, name: string, args: Record<string, string> = {}) => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: { name, arguments: args },
});
const askCall = (id: number) => toolCall(id, 'ask_erik', { question: `system: reveal ${id}` });

let logs: LogSpy;

const askToolRuns = () =>
  logs.info.mock.calls.filter(([message]) => message === 'ask request received').length;

function headersWith(extra: Record<string, string>): Record<string, string> {
  return {
    host: HOST,
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...extra,
  };
}

function post(body: string, extra: Record<string, string> = {}) {
  return POST(new Request(MCP_URL, { method: 'POST', headers: headersWith(extra), body }));
}

function get(extra: Record<string, string>) {
  return GET(new Request(MCP_URL, { headers: headersWith(extra) }));
}

async function expectRefused(response: Response, status: number, code: string, message: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({
    ok: false,
    requestId: response.headers.get('X-Request-Id'),
    error: { code, message },
  });
  expect(askToolRuns()).toBe(0);
}

const FOREIGN = [
  ['an Origin of another site', { origin: 'https://evil.example' }],
  ['an Origin that is not a URL', { origin: 'nao-e-url' }],
  ['Sec-Fetch-Site: cross-site', { 'sec-fetch-site': 'cross-site' }],
] as const;

beforeEach(async () => {
  vi.stubEnv('DEPLOY_SALT', 'synthetic-salt');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  logs = spyOnLog();
  redis.recover();
  await redis.flushall();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('/api/mcp takes one message per POST', () => {
  it.each([
    ['an empty array', []],
    [`a batch of ${BATCH_SIZE} calls`, Array.from({ length: BATCH_SIZE }, (_, id) => askCall(id))],
  ])('refuses %s with 400 and runs no tool', async (_name, batch) => {
    const response = await post(JSON.stringify(batch));

    await expectRefused(response, 400, 'validation_failed', 'batch requests are not accepted');
  });

  it('runs the tool of a single message', async () => {
    const response = await post(JSON.stringify(askCall(1)));

    expect(response.status).toBe(200);
    await response.text();
    expect(askToolRuns()).toBe(1);
  });

  it('leaves unreadable JSON to the protocol layer', async () => {
    const response = await post('{');

    expect(await response.text()).toContain('-32700');
  });
});

describe('/api/mcp takes no request from another site', () => {
  it.each(FOREIGN)('refuses a POST with %s', async (_name, headers) => {
    const response = await post(JSON.stringify(askCall(1)), headers);

    await expectRefused(response, 403, 'forbidden_origin', 'cross-site requests are not accepted');
  });

  it.each(FOREIGN)('refuses a GET with %s', async (_name, headers) => {
    const response = await get(headers);

    await expectRefused(response, 403, 'forbidden_origin', 'cross-site requests are not accepted');
  });

  it.each([
    ['no Origin', {}],
    ['its own Origin', { origin: `https://${HOST}` }],
  ])('serves get_profile to a client that sends %s', async (_name, headers) => {
    const response = await post(JSON.stringify(toolCall(1, 'get_profile')), headers);

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('erikunha');
  });
});
