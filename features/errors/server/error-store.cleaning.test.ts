import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_MESSAGE_LENGTH, MAX_STACK_LENGTH } from '@/lib/errors/report-limits';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { spyOnLog } from '@/tests/support/log';
import { type StoredReport, storeErrorReport } from './error-store';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

const DAY = '2026-12-04';
const RELEASE = 'abc1234';
const TIMESTAMP = `${DAY}T11:59:59.123Z`;
const EMAIL = 'jane.doe@example.com';
const JWT = [`eyJ${'h'.repeat(17)}`, 'p'.repeat(40), 's'.repeat(40)].join('.');
const USER_AGENT_LIMIT = 500;
const STORED_STACK_LIMIT = 4096;

async function onlyRecord(): Promise<Record<string, unknown>> {
  const [member] = await redis.smembers(`errday:${DAY}`);
  const [release, fingerprint] = String(member).split(':');
  return (await redis.get(`err:${release}:${DAY}:${fingerprint}`)) as Record<string, unknown>;
}

const store = (report: StoredReport) =>
  storeErrorReport(report, { source: 'client', errId: 'e1', requestId: 'e1', day: DAY });

async function postClientReport(
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<Response> {
  const { POST } = await import('@/app/api/log/route');
  return POST(
    new NextRequest('http://localhost/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ level: 'error', message: 'boom', ...body }),
    }),
  );
}

function cutAt(limit: number, secret: string, keptOfSecret: number): string {
  const lead = 'failed for '.repeat(limit).slice(0, limit - keptOfSecret - 1);
  return `${lead} ${secret}`.slice(0, limit);
}

beforeEach(async () => {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  redis.recover();
  await redis.flushall();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${DAY}T12:00:00.000Z`));
  spyOnLog();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('a secret split where the browser cut the field', () => {
  it.each([
    ['an email address', EMAIL, 12],
    ['a JSON web token', JWT, 30],
    ['a password', `password=${'z9'.repeat(8)}`, 13],
  ])('keeps no part of %s cut at the message limit', async (_label, secret, kept) => {
    await postClientReport({ message: cutAt(MAX_MESSAGE_LENGTH, secret, kept) });

    const { message } = await onlyRecord();
    expect(message).not.toContain(secret.slice(0, kept));
    expect(message).toMatch(/failed for .*[ =]<cut>$/s);
  });

  it('keeps no part of an email address cut at the stack limit', async () => {
    const lead = `Error: x\n    at f (a.js:1:2)\n token=${'z9'.repeat(MAX_STACK_LENGTH)}`;
    const stack = `${lead.slice(0, MAX_STACK_LENGTH - 13)} ${EMAIL}`.slice(0, MAX_STACK_LENGTH);
    expect(stack.endsWith(EMAIL.slice(0, 12))).toBe(true);

    await store({ level: 'error', message: 'boom', stack });

    expect(JSON.stringify(await onlyRecord())).not.toContain(EMAIL.slice(0, 12));
  });

  it('marks a full field of one run as cut rather than leaving it empty', async () => {
    await postClientReport({ message: 'x'.repeat(MAX_MESSAGE_LENGTH) });

    expect((await onlyRecord()).message).toBe('<cut>');
  });

  it.each([
    ['a serialized object', (kind: string) => JSON.stringify({ kind, detail: 'x'.repeat(3000) })],
    ['a name and a blob', (kind: string) => `${kind}:${'y'.repeat(3000)}`],
  ])('keeps two errors apart when each is %s with no space', async (_label, messageOf) => {
    for (const kind of ['RangeError', 'TypeError']) {
      await postClientReport({ message: messageOf(kind).slice(0, MAX_MESSAGE_LENGTH) });
    }

    expect(await redis.smembers(`errday:${DAY}`)).toHaveLength(2);
  });

  it('keeps the last word of a field below the limit', async () => {
    const message = 'x'.repeat(MAX_MESSAGE_LENGTH - 1);

    await postClientReport({ message });

    expect((await onlyRecord()).message).toBe(message);
  });

  it('cleans the user agent before it cuts it', async () => {
    const straddling = `${'a '.repeat(USER_AGENT_LIMIT).slice(0, USER_AGENT_LIMIT - 13)} ${EMAIL}`;

    await postClientReport({}, { 'user-agent': straddling });

    const stored = String((await onlyRecord()).userAgent);
    expect(stored).not.toContain(EMAIL.slice(0, 12));
    expect(stored.length).toBeLessThanOrEqual(USER_AGENT_LIMIT);
  });

  it('cuts the stored stack after cleaning it', async () => {
    const stack = `${'a '.repeat(STORED_STACK_LIMIT).slice(0, STORED_STACK_LIMIT - 13)} ${EMAIL}`;

    await store({ level: 'error', message: 'boom', stack });

    expect(JSON.stringify(await onlyRecord())).not.toContain(EMAIL.slice(0, 12));
  });
});

describe('queries and fragments', () => {
  it('leave the page address and the stack frames, which keep line and column', async () => {
    await store({
      level: 'error',
      message: 'boom',
      url: 'https://jane:pw@erikunha.dev/pt?name=Jane+Doe#access=1',
      stack: 'Error: boom\n    at f (https://erikunha.dev/a.js?name=Jane+Doe:12:34)',
    });

    const record = await onlyRecord();
    expect(record.url).toBe('https://<token>@erikunha.dev/pt');
    expect(record.stack).toBe('Error: boom\n    at f (https://erikunha.dev/a.js:12:34)');
  });
});

describe('a query in free text', () => {
  it('leaves the message and the first line of the stack', async () => {
    const message = "GET '/api/contact?name=Maria' failed";

    await store({ level: 'error', message, stack: `Error: ${message}\n    at f (a.js:1:2)` });

    const record = await onlyRecord();
    expect(record.message).toBe("GET '/api/contact' failed");
    expect(record.stack).toBe("Error: GET '/api/contact' failed\n    at f (a.js:1:2)");
  });
});

describe('every stored string field', () => {
  const HOSTILE: Record<keyof Required<Omit<StoredReport, 'vw'>>, string> = {
    level: EMAIL,
    message: EMAIL,
    stack: EMAIL,
    url: `https://erikunha.dev/${EMAIL}`,
    ts: EMAIL,
    release: EMAIL,
    motion: EMAIL,
    digest: EMAIL,
    userAgent: EMAIL,
  };

  it.each(Object.entries(HOSTILE))('stores no personal value in %s', async (field, value) => {
    await store({ level: 'error', message: 'boom', [field]: value } as StoredReport);

    expect(JSON.stringify(await onlyRecord())).not.toContain('jane');
  });

  it('stores no field that has no cleaning rule', async () => {
    await store({ level: 'error', message: 'boom', note: EMAIL } as StoredReport);

    expect(await onlyRecord()).not.toHaveProperty('note');
  });

  it('keeps the values that have the right shape', async () => {
    const report: StoredReport = {
      level: 'warn',
      message: 'boom',
      url: 'https://erikunha.dev/pt',
      ts: TIMESTAMP,
      release: RELEASE,
      motion: 'reduce',
      vw: 390,
      digest: '2918476530@E394',
      userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
    };

    await store(report);

    expect(await onlyRecord()).toMatchObject(report);
  });

  it.each([
    ['ts', 'yesterday'],
    ['release', 'evil.example'],
    ['release', 'jane-doe'],
    ['motion', 'jane'],
    ['digest', `sk-${'a1'.repeat(10)}`],
    ['vw', 'jane'],
  ])('drops a %s of the wrong shape: %s', async (field, value) => {
    await store({ level: 'error', message: 'boom', [field]: value } as StoredReport);

    expect(await onlyRecord()).not.toHaveProperty(field);
  });

  it('stores a report whose page address is over the limit, without the address', async () => {
    const res = await postClientReport({ url: `https://erikunha.dev/${'a'.repeat(2000)}` });

    expect(res.status).toBe(200);
    expect(await onlyRecord()).not.toHaveProperty('url');
  });
});
