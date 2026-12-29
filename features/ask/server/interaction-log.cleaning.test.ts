import { performance } from 'node:perf_hooks';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askLogKey, persistAskInteraction } from '@/features/ask/server/interaction-log';
import { ASK_MAX_QUESTION_CHARS } from '@/features/ask/wire/limits';
import { MAX_STACK_LENGTH } from '@/lib/errors/report-limits';
import { withoutSecrets } from '@/lib/log/redact';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));

const PERSIST_TIME_BOUND_MS = 250;
const DATE = '2026-12-26';

const VALUE = 'z9'.repeat(8);
const API_KEY = `sk-ant-${'x1'.repeat(11)}`;
const WEB_TOKEN = [`eyJ${'h'.repeat(17)}`, 'p'.repeat(14), 's'.repeat(14)].join('.');
const SPLIT_PASSWORD = ['ab', VALUE].join(',');
const STORE_URL = `redis://u:${SPLIT_PASSWORD}@db.example.io:6379`;
const GOOGLE_KEY = `AIza${'Sy1234567890'.repeat(3).slice(0, 35)}`;
const DIGIT_GROUPS = ['9876', '5432', '1098'].join(' ');

async function stored(question: string, answer: string) {
  await persistAskInteraction({
    requestId: 'req-cleaning',
    ts: `${DATE}T12:00:00.000Z`,
    question,
    answer,
    inputTokens: 1,
    outputTokens: 1,
    durationMs: 1,
    status: 'completed',
  });
  return (await redis.get(askLogKey(DATE, 'req-cleaning'))) as {
    question: string;
    answer: string;
  };
}

beforeEach(async () => {
  redis.recover();
  await redis.flushall();
});

describe('the ask log removes what the application logs remove', () => {
  it.each([
    ['a password assignment', `password=${VALUE}`, VALUE, 'password=<token>'],
    ['a Portuguese password', `senha: ${VALUE}`, VALUE, 'senha: <token>'],
    ['a bearer token', `Bearer ${VALUE}`, VALUE, 'Bearer <token>'],
    ['an API key', `my key is ${API_KEY}`, API_KEY, 'my key is <token>'],
    ['a web token', `jwt ${WEB_TOKEN}`, WEB_TOKEN, 'jwt <token>'],
    ['a secret in a query', `open /a?token=${VALUE}`, VALUE, 'open /a?token=<token>'],
    ['a password in a URL', `open ${STORE_URL}`, VALUE, 'open redis://<token>@db.example.io:6379'],
    ['a password of digit groups', `senha=${DIGIT_GROUPS}`, '5432', 'senha=<token>'],
    ['a password shaped as a phone', 'senha=(11)9 8765 4321', '4321', 'senha=<token>'],
    ['a whole Google key', `key ${GOOGLE_KEY} leaked`, 'Sy1', 'key <token> leaked'],
  ])('keeps %s out of the stored question and answer', async (_label, text, secret, cleaned) => {
    const record = await stored(text, text);

    expect(JSON.stringify(record)).not.toContain(secret);
    expect(record).toMatchObject({ question: cleaned, answer: cleaned });
  });

  it.each([
    ['email me at jane.doe@example.com', 'email me at [redacted-email]'],
    ['ligue 11 99999-9999', 'ligue [redacted-phone]'],
    ['cpf 123.456.789-09', 'cpf [redacted-id]'],
    ['US line 415-555-2671', 'US line [redacted-phone]'],
    ['password=11 99999-9999ramal', 'password=<token>ramal'],
    ['password=11 9 99999999ramal', 'password=<token>ramal'],
    [
      `password=${VALUE}, mail jane.doe@example.com, 11999999999`,
      'password=<token>, mail [redacted-email], [redacted-phone]',
    ],
  ])('keeps its own placeholder for contact details in %s', async (text, cleaned) => {
    expect(await stored(text, 'ok')).toMatchObject({ question: cleaned });
  });

  it('caps the stored question after email redaction expands it', async () => {
    const marker = '[redacted-email]';
    const prefix = 'x'.repeat(ASK_MAX_QUESTION_CHARS - marker.length - 1);

    const { question } = await stored(`${prefix} a@b.co for work?`, 'ok');

    expect(question).toHaveLength(ASK_MAX_QUESTION_CHARS);
    expect(question).toBe(`${prefix} ${marker}`);
  });

  it.each([
    'there from 2019 to 2024 and 2024-2026',
    'R$ 15.000 - 25.000 or US$ 1,500.00 a month',
    'react@19.2.0, next@16.0.1 and Node 26.15.1',
    'CEP 01310-100',
    'commit 4f3a9c2b1d7e8f901234567890123456789012ab and 872855fe',
    'how does he store a password?',
    'password, token and secret are words',
    'what is his password: unknown',
    'a basic question about bearer tokens',
  ])('stores ordinary text whole, in both stores: %s', async (text) => {
    expect(await stored(text, text)).toMatchObject({ question: text, answer: text });
    expect(withoutSecrets(text)).toBe(text);
  });

  it.each(['password="a', 'authorization:', 'a://b:', 'token=', '11 9', '99999-', 'eyJaaaa.'])(
    `stores ${MAX_STACK_LENGTH} hostile characters of %j inside the time bound`,
    async (unit) => {
      const text = unit
        .repeat(Math.ceil(MAX_STACK_LENGTH / unit.length))
        .slice(0, MAX_STACK_LENGTH);
      await stored('warm up', 'warm up');
      const startedAt = performance.now();

      await stored(text, text);

      expect(performance.now() - startedAt).toBeLessThan(PERSIST_TIME_BOUND_MS);
    },
  );
});
