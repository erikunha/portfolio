import { type APIResponse, expect, test } from '@/tests/e2e/_helpers/test';

const SYNTHETIC_REQUEST_ID = '00000000-0000-4000-8000-000000000000';
const STATUS_OK = 200;
const STATUS_TOO_MANY = 429;
const STATUS_UNAVAILABLE = 503;
const HEALTH_BY_STATUS: Record<number, string> = {
  [STATUS_OK]: 'ok',
  [STATUS_UNAVAILABLE]: 'degraded',
};

async function readMcpMessage(res: APIResponse): Promise<Record<string, unknown>> {
  const contentType = res.headers()['content-type'] ?? '';
  expect(contentType).toMatch(/application\/json|text\/event-stream/);
  if (contentType.includes('application/json')) return res.json();
  const body = await res.text();
  const dataLine = body
    .split('\n')
    .find((line) => line.startsWith('data:') && line.slice('data:'.length).trim());
  if (!dataLine) throw new Error(`no SSE data: line in /api/mcp response: ${JSON.stringify(body)}`);
  return JSON.parse(dataLine.slice('data:'.length).trim());
}

async function skipWhenRateLimited(res: APIResponse): Promise<void> {
  if (res.status() !== STATUS_TOO_MANY) return;
  expect(await res.json()).toMatchObject({ ok: false, error: { code: 'rate_limited' } });
  if (process.env.CI) throw new Error('Rate-limit hit in CI, check window configuration');
  test.skip(
    true,
    'the forget limiter is engaged on this server; rerun after its window. The 429 contract is asserted in app/api/log/forget/route.contract.test.ts',
  );
}

test.describe('observability smoke', { tag: '@cross-browser' }, () => {
  test('/api/log accepts a structured error payload (unified envelope)', async ({
    request,
    baseURL,
  }) => {
    const res = await request.post('/api/log', {
      data: {
        level: 'error',
        message: '[smoke] synthetic test error',
        stack: 'Error: smoke\n  at test',
        url: new URL('/smoke', baseURL).href,
        userAgent: 'playwright/smoke',
        ts: new Date().toISOString(),
      },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true });
    expect(typeof body.requestId).toBe('string');
    expect(res.headers()['x-request-id']).toBeTruthy();
  });

  test('/api/log rejects an invalid payload with 400 + validation_failed', async ({ request }) => {
    const res = await request.post('/api/log', {
      data: { not_a_valid_field: 'oops' },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
  });

  test('/api/log/forget accepts a UUID requestId and returns unified envelope', async ({
    request,
  }) => {
    const res = await request.post('/api/log/forget', {
      data: { requestId: SYNTHETIC_REQUEST_ID },
    });
    await skipWhenRateLimited(res);
    expect(res.status()).toBe(STATUS_OK);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true });
    expect(typeof body.requestId).toBe('string');
    expect(body.deleted).toBeUndefined();
  });

  test('/api/log/forget rejects non-UUID requestId with 400 + validation_failed', async ({
    request,
  }) => {
    const res = await request.post('/api/log/forget', {
      data: { requestId: 'not-a-uuid' },
    });
    await skipWhenRateLimited(res);
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
  });

  test('GET /api/healthz answers 200 with ok or 503 with degraded, never a mixed pair, and is not cached', async ({
    request,
  }) => {
    const res = await request.get('/api/healthz');
    const body = (await res.json()) as { status: string; sha: string };
    expect(body.status, `healthz answered ${res.status()} with status ${body.status}`).toBe(
      HEALTH_BY_STATUS[res.status()],
    );
    expect(res.headers()['cache-control']).toBe('no-store');
    expect(typeof body.sha).toBe('string');
    expect(body.sha.length).toBeGreaterThan(0);
    expect(body).not.toHaveProperty('psiLastRun');
  });

  test('GET /api/status reports freshness with 200 whether or not the data is stale', async ({
    request,
  }) => {
    const res = await request.get('/api/status');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      sha: string;
      stale: boolean;
      psiLastRun: string | null;
      psiAgeMs: number | null;
    };
    expect(typeof body.sha).toBe('string');
    expect(body.sha.length).toBeGreaterThan(0);
    expect(typeof body.stale).toBe('boolean');
    expect(body.psiLastRun === null || typeof body.psiLastRun === 'string').toBe(true);
    expect(body.psiAgeMs === null || typeof body.psiAgeMs === 'number').toBe(true);
  });

  test('GET /.well-known/agent.json returns a valid capability manifest', async ({ request }) => {
    const res = await request.get('/.well-known/agent.json');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toMatch(/application\/json/);
    const body = (await res.json()) as {
      mcp?: { transport?: string; url?: string; tools?: string[] };
      endpoints?: Array<{ url?: string }>;
    };
    expect(body.mcp?.transport).toBe('streamable-http');
    expect(body.mcp?.url).toMatch(/\/api\/mcp$/);
    expect(body.mcp?.tools).toContain('get_profile');
    expect(body.mcp?.tools).toContain('ask_erik');
    expect(body.endpoints?.some((e) => e.url?.includes('/api/ask'))).toBe(true);
  });

  test('POST /api/mcp initialize returns a valid MCP JSON or SSE response', async ({ request }) => {
    const res = await request.post('/api/mcp', {
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      data: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'smoke-test', version: '1.0.0' },
        },
      },
    });
    expect(res.status()).toBe(200);
    const message = (await readMcpMessage(res)) as {
      jsonrpc?: string;
      result?: {
        serverInfo?: { name?: string };
        capabilities?: Record<string, unknown>;
      };
      error?: unknown;
    };
    expect(message.jsonrpc).toBe('2.0');
    expect(message.error).toBeUndefined();
    expect(message.result?.serverInfo?.name).toBeTruthy();
    expect(message.result?.capabilities).toHaveProperty('tools');
  });
});
