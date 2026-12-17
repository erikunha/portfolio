import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMAIL_PLACEHOLDER } from '@/features/ask/server/redact-pii';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';

const QUESTION_BODY_BYTES = 8_192;
const LOGGED_QUESTION_CHARS = 500;
const PERSIST_TIME_BOUND_MS = 100;

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));

const interaction = {
  requestId: 'req-cost',
  ts: '2026-11-13T12:00:00.000Z',
  ipHash: 'hashed-ip',
  answer: 'A',
  inputTokens: 10,
  outputTokens: 20,
  durationMs: 100,
  status: 'completed' as const,
};

async function storedQuestion(question: string): Promise<string> {
  const { persistAskInteraction, askLogKey } = await import(
    '@/features/ask/server/interaction-log'
  );
  await persistAskInteraction({ ...interaction, question });
  const stored = (await redis.get(
    askLogKey(interaction.ts.slice(0, 10), interaction.requestId),
  )) as {
    question: string;
  };
  return stored.question;
}

describe('ask log redaction cost and cut', () => {
  beforeEach(async () => {
    redis.recover();
    await redis.flushall();
  });

  it.each([
    ['hyphen-separated digits', '1-'.repeat(QUESTION_BODY_BYTES / 2)],
    ['one long local-part run', 'a'.repeat(QUESTION_BODY_BYTES)],
    ['letters then an unfinished domain', `${'a'.repeat(QUESTION_BODY_BYTES - 2)}@b`],
  ])('persists an 8KB question of %s inside the time bound', async (_label, question) => {
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    await persistAskInteraction({ ...interaction, question: 'warm up' });
    const startedAt = performance.now();
    await persistAskInteraction({ ...interaction, question });
    expect(performance.now() - startedAt).toBeLessThan(PERSIST_TIME_BOUND_MS);
  });

  it.each([
    ['a plain local part', 'jane.doe'],
    ['a plus-tagged local part', 'jane+news'],
  ])('never stores a partial address that crosses the cut: %s', async (_label, local) => {
    const address = `${local}@example.com`;
    const lead = 'x '.repeat((LOGGED_QUESTION_CHARS - 6) / 2);
    const question = `${lead}${address} trailing words`;
    expect(question.indexOf(address)).toBeLessThan(LOGGED_QUESTION_CHARS);
    expect(question.indexOf(address) + address.length).toBeGreaterThan(LOGGED_QUESTION_CHARS);

    const stored = await storedQuestion(question);

    expect(stored).not.toContain(local.slice(0, 3));
    expect(stored.endsWith(EMAIL_PLACEHOLDER.slice(0, LOGGED_QUESTION_CHARS - lead.length))).toBe(
      true,
    );
  });
});
