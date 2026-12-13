import type { Page, Route } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import {
  type ContactMockState,
  contactReply,
  installContactMock,
} from '../../tests/e2e/_helpers/mock-contact';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ID = '3b241101-e2bb-4255-8caf-4136c566a962';

const PROTOCOL: ReadonlyArray<readonly [ContactMockState, number, boolean, string | undefined]> = [
  ['happy', 200, true, undefined],
  ['honeypot', 200, true, undefined],
  ['queued', 202, false, 'queued'],
  ['validation-error', 400, false, 'validation_failed'],
  ['rate-limit', 429, false, 'rate_limited'],
  ['storage-unavailable', 502, false, 'storage_unavailable'],
  ['delivery-unavailable', 502, false, 'delivery_unavailable'],
  ['server-error', 502, false, 'internal_error'],
];

type Fulfilled = { status?: number; headers?: Record<string, string>; body?: string };

function fakePage() {
  let handler: ((route: Route) => Promise<void>) | undefined;
  const page = {
    route: async (_pattern: string, fn: (route: Route) => Promise<void>) => {
      handler = fn;
    },
  } as unknown as Page;
  const attempt = async (): Promise<Fulfilled> => {
    const sent: Fulfilled[] = [];
    const route = {
      fulfill: async (reply: Fulfilled) => void sent.push(reply),
    } as unknown as Route;
    await handler?.(route);
    return sent[0] ?? {};
  };
  return { page, attempt };
}

const bodyOf = (reply: Fulfilled) => JSON.parse(reply.body ?? '{}');

describe('contactReply', () => {
  it.each(PROTOCOL)('%s answers %i, ok %s, code %s', (state, status, ok, code) => {
    const reply = contactReply(state, ID);

    expect(reply.status).toBe(status);
    expect(reply.body.ok).toBe(ok);
    expect(reply.body.error?.code).toBe(code);
  });

  it.each(PROTOCOL)('%s carries the same id in the header and the body', (state) => {
    const reply = contactReply(state, ID);

    expect(reply.body.requestId).toBe(ID);
    expect(reply.headers['X-Request-Id']).toBe(ID);
  });
});

describe('installContactMock', () => {
  it('gives each attempt its own UUID v4, equal in the header and the body', async () => {
    const { page, attempt } = fakePage();
    const mock = await installContactMock(page, { contact: 'queued' });

    const first = await attempt();
    const second = await attempt();

    const ids = [bodyOf(first).requestId, bodyOf(second).requestId];
    expect(ids[0]).toMatch(UUID_V4);
    expect(ids[1]).toMatch(UUID_V4);
    expect(ids[0]).not.toBe(ids[1]);
    expect(first.headers?.['X-Request-Id']).toBe(ids[0]);
    expect(second.headers?.['X-Request-Id']).toBe(ids[1]);
    expect(mock.requestIds()).toEqual(ids);
  });

  it('reads the state at request time, so a scenario can change between attempts', async () => {
    const { page, attempt } = fakePage();
    const state: { contact?: ContactMockState } = { contact: 'storage-unavailable' };
    await installContactMock(page, state);

    const failed = await attempt();
    state.contact = 'happy';
    const delivered = await attempt();

    expect(failed.status).toBe(502);
    expect(bodyOf(failed).error.code).toBe('storage_unavailable');
    expect(delivered.status).toBe(200);
    expect(bodyOf(delivered).ok).toBe(true);
  });

  it('answers only after the hold is released and records the id at that time', async () => {
    const { page, attempt } = fakePage();
    const hold = Promise.withResolvers<void>();
    const mock = await installContactMock(page, { contact: 'happy' }, { hold: hold.promise });

    let settled = false;
    const pending = attempt().then((reply) => {
      settled = true;
      return reply;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);
    hold.resolve();
    const reply = await pending;

    expect(reply.status).toBe(200);
    expect(mock.requestIds()).toEqual([bodyOf(reply).requestId]);
  });

  it('refuses a request when no contact state is configured', async () => {
    const { page, attempt } = fakePage();
    await installContactMock(page, {});

    await expect(attempt()).rejects.toThrow('no mock configured for contact state "undefined"');
  });
});
