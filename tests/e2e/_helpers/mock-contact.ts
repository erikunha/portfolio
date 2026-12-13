import type { Page } from '@playwright/test';

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type ContactMockState =
  | 'happy'
  | 'honeypot'
  | 'queued'
  | 'validation-error'
  | 'rate-limit'
  | 'storage-unavailable'
  | 'delivery-unavailable'
  | 'server-error';

export type ContactMockSource = { contact?: ContactMockState };

export type ContactMockOptions = { hold?: Promise<unknown> | undefined };

export type ContactMock = { requestIds: () => readonly string[] };

type ContactErrorBody = { code: string; message: string };

export type ContactReply = {
  status: number;
  headers: { 'X-Request-Id': string };
  body: { ok: boolean; requestId: string; error?: ContactErrorBody };
};

const HTTP = { ok: 200, accepted: 202, badRequest: 400, tooManyRequests: 429, badGateway: 502 };

const FAILURES: Record<
  Exclude<ContactMockState, 'happy' | 'honeypot'>,
  { status: number; error: ContactErrorBody }
> = {
  queued: {
    status: HTTP.accepted,
    error: { code: 'queued', message: 'saved for a later attempt' },
  },
  'validation-error': {
    status: HTTP.badRequest,
    error: { code: 'validation_failed', message: 'name is required' },
  },
  'rate-limit': {
    status: HTTP.tooManyRequests,
    error: { code: 'rate_limited', message: 'too many requests, try again in 10 minutes' },
  },
  'storage-unavailable': {
    status: HTTP.badGateway,
    error: { code: 'storage_unavailable', message: 'storage unavailable' },
  },
  'delivery-unavailable': {
    status: HTTP.badGateway,
    error: { code: 'delivery_unavailable', message: 'delivery unavailable' },
  },
  'server-error': {
    status: HTTP.badGateway,
    error: { code: 'internal_error', message: 'internal server error' },
  },
};

export function contactReply(state: ContactMockState, requestId: string): ContactReply {
  const headers = { 'X-Request-Id': requestId };
  if (state === 'happy' || state === 'honeypot') {
    return { status: HTTP.ok, headers, body: { ok: true, requestId } };
  }
  const { status, error } = FAILURES[state];
  return { status, headers, body: { ok: false, requestId, error } };
}

export async function installContactMock(
  page: Page,
  source: ContactMockSource,
  options: ContactMockOptions = {},
): Promise<ContactMock> {
  const requestIds: string[] = [];
  await page.route('**/api/contact', async (route) => {
    const state = source.contact;
    if (state === undefined) {
      throw new Error(
        `installMockBackend: no mock configured for contact state "${String(state)}"`,
      );
    }
    await options.hold;
    const requestId = crypto.randomUUID();
    requestIds.push(requestId);
    const { status, headers, body } = contactReply(state, requestId);
    await route.fulfill({
      status,
      contentType: 'application/json',
      headers,
      body: JSON.stringify(body),
    });
  });
  return { requestIds: () => requestIds };
}
