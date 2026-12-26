export const SYNTHETIC_VISITOR = {
  name: 'Ada Visitor',
  email: 'ada.visitor@example.com',
  message: 'A synthetic contact message for the contract.',
} as const;

export const REQUEST_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const MESSAGE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const UNEXPECTED_SERVER_TEXT = 'SERVER-TEXT-THE-UI-MUST-NOT-SHOW';

export type CopyPath = readonly ['errors', string] | readonly ['queued', 'message'];

export interface ServerVector {
  id: string;
  name: string;
  upstream: {
    save: 'stored' | 'fails';
    resend: 'accepts' | 'rejects';
    admission: 'admitted' | 'full' | 'throws';
    confirm: 'absent' | 'pending' | 'unreadable';
    discard: 'discarded' | 'throws';
    allowed: boolean;
    body: 'valid' | 'invalid-email';
  };
  status: number;
  ok: boolean;
  code: string | null;
  message: CopyPath | null;
  calls: { save: number; send: number; admission: number; confirm: number; discard: number };
}

const calls = (
  save: number,
  send: number,
  admission: number,
  confirm: number,
  discard: number,
) => ({ save, send, admission, confirm, discard });

const upstream = (overrides: Partial<ServerVector['upstream']> = {}): ServerVector['upstream'] => ({
  save: 'stored',
  resend: 'accepts',
  admission: 'admitted',
  confirm: 'absent',
  discard: 'discarded',
  allowed: true,
  body: 'valid',
  ...overrides,
});

export const SERVER_VECTORS: readonly ServerVector[] = [
  {
    id: 'accepted',
    name: 'Resend accepts the message',
    upstream: upstream(),
    status: 200,
    ok: true,
    code: null,
    message: null,
    calls: calls(1, 1, 0, 0, 0),
  },
  {
    id: 'queued',
    name: 'Resend fails and the outbox admits the message',
    upstream: upstream({ resend: 'rejects' }),
    status: 202,
    ok: false,
    code: 'queued',
    message: ['queued', 'message'],
    calls: calls(1, 1, 1, 0, 0),
  },
  {
    id: 'queued-after-ambiguous-write',
    name: 'the outbox write throws and the entry is confirmed pending',
    upstream: upstream({ resend: 'rejects', admission: 'throws', confirm: 'pending' }),
    status: 202,
    ok: false,
    code: 'queued',
    message: ['queued', 'message'],
    calls: calls(1, 1, 1, 1, 0),
  },
  {
    id: 'sent-without-a-copy',
    name: 'the message cannot be stored and Resend accepts it',
    upstream: upstream({ save: 'fails' }),
    status: 200,
    ok: true,
    code: null,
    message: null,
    calls: calls(1, 1, 0, 0, 0),
  },
  {
    id: 'storage_unavailable',
    name: 'the message cannot be stored and Resend refuses it',
    upstream: upstream({ save: 'fails', resend: 'rejects' }),
    status: 502,
    ok: false,
    code: 'storage_unavailable',
    message: ['errors', 'storageUnavailable'],
    calls: calls(1, 1, 1, 1, 1),
  },
  {
    id: 'delivery_unavailable-outbox-full',
    name: 'Resend fails and the outbox is full',
    upstream: upstream({ resend: 'rejects', admission: 'full' }),
    status: 502,
    ok: false,
    code: 'delivery_unavailable',
    message: ['errors', 'retryUnavailable'],
    calls: calls(1, 1, 1, 0, 1),
  },
  {
    id: 'delivery_unavailable-state-unreadable',
    name: 'the outbox write throws and its state cannot be read',
    upstream: upstream({ resend: 'rejects', admission: 'throws', confirm: 'unreadable' }),
    status: 502,
    ok: false,
    code: 'delivery_unavailable',
    message: ['errors', 'retryUnavailable'],
    calls: calls(1, 1, 1, 1, 0),
  },
  {
    id: 'validation_failed',
    name: 'the email is not valid',
    upstream: upstream({ body: 'invalid-email' }),
    status: 400,
    ok: false,
    code: 'validation_failed',
    message: null,
    calls: calls(0, 0, 0, 0, 0),
  },
  {
    id: 'rate_limited',
    name: 'the limiter denies the request',
    upstream: upstream({ allowed: false }),
    status: 429,
    ok: false,
    code: 'rate_limited',
    message: ['errors', 'rateLimited'],
    calls: calls(0, 0, 0, 0, 0),
  },
];

export interface ClientVector {
  id: string;
  name: string;
  status: number;
  body: unknown;
  raw?: string;
  view: 'delivered' | 'queued' | 'error';
  message: CopyPath | null;
}

const failure = (code: string) => ({
  ok: false,
  requestId: 'a-request-id',
  error: { code, message: UNEXPECTED_SERVER_TEXT },
});

export const CLIENT_VECTORS: readonly ClientVector[] = [
  {
    id: '200-accepted',
    name: '200 accepted',
    status: 200,
    body: { ok: true, requestId: 'a-request-id' },
    view: 'delivered',
    message: null,
  },
  {
    id: '202-queued',
    name: '202 queued',
    status: 202,
    body: failure('queued'),
    view: 'queued',
    message: null,
  },
  {
    id: '502-storage_unavailable',
    name: '502 storage_unavailable',
    status: 502,
    body: failure('storage_unavailable'),
    view: 'error',
    message: ['errors', 'storageUnavailable'],
  },
  {
    id: '502-delivery_unavailable',
    name: '502 delivery_unavailable',
    status: 502,
    body: failure('delivery_unavailable'),
    view: 'error',
    message: ['errors', 'retryUnavailable'],
  },
  {
    id: '400-validation_failed',
    name: '400 validation_failed',
    status: 400,
    body: failure('validation_failed'),
    view: 'error',
    message: ['errors', 'requestFailed'],
  },
  {
    id: '429-rate_limited',
    name: '429 rate_limited',
    status: 429,
    body: failure('rate_limited'),
    view: 'error',
    message: ['errors', 'rateLimited'],
  },
  {
    id: '502-generic',
    name: '502 with a generic internal_error',
    status: 502,
    body: failure('internal_error'),
    view: 'error',
    message: ['errors', 'requestFailed'],
  },
  {
    id: '200-unexpected-json',
    name: '200 with JSON the form does not know',
    status: 200,
    body: { accepted: 'yes', detail: UNEXPECTED_SERVER_TEXT },
    view: 'error',
    message: ['errors', 'requestFailed'],
  },
  {
    id: '502-not-json',
    name: '502 with an HTML body from a gateway',
    status: 502,
    body: null,
    raw: '<html><body>Bad Gateway</body></html>',
    view: 'error',
    message: ['errors', 'requestFailed'],
  },
  {
    id: '202-unknown-code',
    name: '202 with a code the form does not know',
    status: 202,
    body: failure('deferred'),
    view: 'error',
    message: ['errors', 'requestFailed'],
  },
  {
    id: '202-ok-true',
    name: '202 that claims ok',
    status: 202,
    body: { ok: true, requestId: 'a-request-id' },
    view: 'error',
    message: ['errors', 'requestFailed'],
  },
];
