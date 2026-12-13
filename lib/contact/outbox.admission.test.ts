import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const FAKE_UPSTASH_URL = 'https://outbox-fake.upstash.invalid';
const OUTBOX_KEY = 'contact:outbox';
const ATTEMPTS_KEY = 'contact:outbox:attempts';
const OUTBOX_CAP = 200;
const RECEIVED_AT = '2026-10-24T02:00:00.000Z';
const RECEIVED_AT_SCORE = String(Date.parse(RECEIVED_AT));
const INITIAL_ATTEMPTS = '0';
const REPLY_FULL = 0;
const REPLY_ADMITTED = 1;
const REPLY_ALREADY_PENDING = 2;
const REPLY_MESSAGE_MISSING = 3;
const RACING_WRITERS = 2;
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;

type Command = (string | number)[];
type Reply = { result: unknown } | { error: string };

function fakeUpstash() {
  const pending = new Map<string, number>();
  const attempts = new Map<string, string>();
  const units: Command[][] = [];
  const evalReplies: Reply[] = [];
  let holdUntilUnits = 0;
  const waiters: Array<() => void> = [];

  const run = ([name, ...args]: Command): Reply => {
    const [key, ...rest] = args.map(String);
    switch (String(name).toLowerCase()) {
      case 'zcard':
        return { result: pending.size };
      case 'zscore': {
        const score = pending.get(rest[0] ?? '');
        return { result: score === undefined ? null : String(score) };
      }
      case 'zadd': {
        const [score, member] = rest.filter((arg) => arg !== 'nx').slice(-2);
        const added = pending.has(member ?? '') ? 0 : 1;
        pending.set(member ?? '', Number(score));
        return { result: added };
      }
      case 'hset': {
        for (let i = 0; i < rest.length; i += 2) attempts.set(rest[i] ?? '', rest[i + 1] ?? '');
        return { result: rest.length / 2 };
      }
      case 'hget':
        return { result: attempts.get(rest[0] ?? '') ?? null };
      case 'eval':
        return evalReplies.shift() ?? { error: 'ERR the fake server runs no Lua' };
      default:
        return { error: `ERR the fake server does not know ${String(name)} on ${key}` };
    }
  };

  const respond = async (unitsInRequest: Command[][]): Promise<Reply[][]> => {
    const replies = unitsInRequest.map((unit) => {
      units.push(unit);
      return unit.map(run);
    });
    for (const wake of waiters.splice(0)) wake();
    while (units.length < holdUntilUnits) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    return replies;
  };

  const fetch = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const path = new URL(String(input)).pathname;
    const body = JSON.parse(String(init?.body)) as Command | Command[];
    if (path === '/multi-exec') {
      const [replies] = await respond([body as Command[]]);
      return Response.json(replies, { status: HTTP_OK });
    }
    if (path === '/pipeline') {
      const replies = await respond((body as Command[]).map((command) => [command]));
      return Response.json(
        replies.map(([reply]) => reply),
        { status: HTTP_OK },
      );
    }
    const [[reply]] = (await respond([[body as Command]])) as [[Reply]];
    return Response.json(reply, { status: 'error' in reply ? HTTP_BAD_REQUEST : HTTP_OK });
  };

  return {
    fetch,
    pending,
    attempts,
    units: () => units,
    replyToEval: (...replies: Reply[]) => evalReplies.push(...replies),
    holdRepliesUntil: (count: number) => {
      holdUntilUnits = count;
    },
  };
}

let server = fakeUpstash();

const admission = (msgId: string): Command[] => [
  [
    'eval',
    expect.any(String),
    3,
    OUTBOX_KEY,
    ATTEMPTS_KEY,
    `contact:msg:${msgId}`,
    msgId,
    RECEIVED_AT_SCORE,
    String(OUTBOX_CAP),
    INITIAL_ATTEMPTS,
  ],
];

function fillOutbox(count: number) {
  for (let i = 0; i < count; i++) server.pending.set(`queued-${i}`, i);
}

describe('contact outbox admission over the Upstash REST transport', () => {
  beforeEach(() => {
    vi.resetModules();
    server = fakeUpstash();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', FAKE_UPSTASH_URL);
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'synthetic-token');
    vi.stubEnv('UPSTASH_DISABLE_TELEMETRY', '1');
    vi.stubGlobal('fetch', vi.fn(server.fetch));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    ['writer-a', 'writer-b'],
    ['writer-b', 'writer-a'],
  ])(
    'two writers racing for the last slot (%s first) each reach the server as one admission unit, so no count read can go stale',
    async (first, second) => {
      fillOutbox(OUTBOX_CAP - 1);
      server.replyToEval({ result: REPLY_ADMITTED }, { result: REPLY_FULL });
      server.holdRepliesUntil(RACING_WRITERS);
      const { enqueueContact } = await import('./outbox');

      const accepted = await Promise.all([
        enqueueContact(first, RECEIVED_AT),
        enqueueContact(second, RECEIVED_AT),
      ]);

      expect(
        server.units(),
        `each admission must check the cap and write in one server unit; the split commands left ${server.pending.size} pending against a cap of ${OUTBOX_CAP}`,
      ).toEqual([admission(first), admission(second)]);
      expect(accepted).toEqual([true, false]);
    },
  );

  it.each([
    { reply: REPLY_ADMITTED, accepted: true },
    { reply: REPLY_ALREADY_PENDING, accepted: true },
    { reply: REPLY_FULL, accepted: false },
  ])('reads the admission reply $reply as accepted $accepted', async ({ reply, accepted }) => {
    server.replyToEval({ result: reply });
    const { enqueueContact } = await import('./outbox');

    expect(await enqueueContact('message-id', RECEIVED_AT)).toBe(accepted);
    expect(server.units()).toEqual([admission('message-id')]);
  });

  it('rejects an admission the server refused because the message is not stored', async () => {
    server.replyToEval({ result: REPLY_MESSAGE_MISSING });
    const { enqueueContact } = await import('./outbox');

    await expect(enqueueContact('message-id', RECEIVED_AT)).rejects.toThrow(
      'message is not stored',
    );
  });

  it('rejects an admission reply it cannot read instead of claiming the message was queued', async () => {
    server.replyToEval({ result: 'OK' });
    const { enqueueContact } = await import('./outbox');

    await expect(enqueueContact('message-id', RECEIVED_AT)).rejects.toThrow('unknown reply');
  });

  it('rejects when the server answers the admission with an error', async () => {
    server.replyToEval({
      error: 'WRONGTYPE Operation against a key holding the wrong kind of value',
    });
    const { enqueueContact } = await import('./outbox');

    await expect(enqueueContact('message-id', RECEIVED_AT)).rejects.toThrow('WRONGTYPE');
  });

  it('refuses an unreadable receivedAt before sending anything to the server', async () => {
    const { enqueueContact } = await import('./outbox');

    await expect(enqueueContact('message-id', 'not a date')).rejects.toThrow(RangeError);
    expect(server.units()).toEqual([]);
  });

  it('confirms a pending id by its outbox score', async () => {
    server.pending.set('message-id', Date.parse(RECEIVED_AT));
    const { isContactPending } = await import('./outbox');

    expect(await isContactPending('message-id')).toBe(true);
    expect(await isContactPending('other-id')).toBe(false);
    expect(server.units()).toEqual([
      [['zscore', OUTBOX_KEY, 'message-id']],
      [['zscore', OUTBOX_KEY, 'other-id']],
    ]);
  });

  it('releases a reserved attempt through one compare-and-decrement unit keyed by the reserved count', async () => {
    server.replyToEval({ result: 1 }, { result: 0 });
    const { releaseContactAttempt } = await import('./outbox');

    expect(await releaseContactAttempt('message-id', 2)).toBe(true);
    expect(await releaseContactAttempt('message-id', 2)).toBe(false);
    expect(server.units()).toEqual([
      [['eval', expect.any(String), 1, ATTEMPTS_KEY, 'message-id', '2', '1']],
      [['eval', expect.any(String), 1, ATTEMPTS_KEY, 'message-id', '2', '1']],
    ]);
  });
});
