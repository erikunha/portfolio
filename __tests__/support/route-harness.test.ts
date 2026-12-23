import type { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { callRoute } from '@/tests/support/route-harness';

const URL_UNDER_TEST = 'http://localhost/api/echo';

async function echo(request: NextRequest): Promise<Response> {
  const body = await request.text();
  return new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`${request.method} `));
        controller.enqueue(new TextEncoder().encode(body));
        controller.close();
      },
    }),
    { status: 201, headers: { 'x-seen': request.headers.get('x-test') ?? '' } },
  );
}

describe('the route harness', () => {
  it('posts a JSON body and reads the whole streamed response', async () => {
    const result = await callRoute(echo, {
      url: URL_UNDER_TEST,
      body: { question: 'hi' },
      headers: { 'x-test': 'yes' },
    });

    expect(result.status).toBe(201);
    expect(result.headers.get('x-seen')).toBe('yes');
    expect(result.text).toBe('POST {"question":"hi"}');
  });

  it('sends a raw string body as is and honours the method', async () => {
    const result = await callRoute(echo, { url: URL_UNDER_TEST, method: 'PUT', body: 'not json' });
    expect(result.text).toBe('PUT not json');
  });

  it('parses a JSON response', async () => {
    const result = await callRoute(async () => Response.json({ ok: true }), {
      url: URL_UNDER_TEST,
      method: 'GET',
    });
    expect(result.json()).toEqual({ ok: true });
  });
});
