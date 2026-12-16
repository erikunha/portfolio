import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SECRET = 'cron-secret-for-tests';
const RUN_AT = '2026-12-04T05:00:00.000Z';
const DAY = '2026-12-03';
const FP_REAL = 'a'.repeat(16);
const FP_FOREIGN = 'b'.repeat(16);
const FP_CRAWLER = 'c'.repeat(16);
const store = new Map<string, unknown>();
const sscan = vi.fn();
const send = vi.fn(async () => ({ data: { id: 'mail-id' }, error: null }));

vi.mock('@/lib/redis/redis', () => ({
  getRedis: () => ({
    sscan,
    mget: async (...keys: string[]) => keys.map((key) => store.get(key) ?? null),
    pipeline: () => ({ set: vi.fn().mockReturnThis(), exec: async () => [] }),
  }),
}));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));
vi.mock('@/lib/log/log', async () => (await import('@/__tests__/helpers/modules')).logModule());

function seed(fingerprint: string, message: string, origin?: string): void {
  store.set(`err:r1:${DAY}:${fingerprint}`, {
    message,
    level: 'error',
    ...(origin ? { origin } : {}),
  });
}

async function run(): Promise<Response> {
  const { GET } = await import('@/app/api/error-digest/route');
  return GET(
    new NextRequest('http://localhost/api/error-digest', {
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
}

const mailText = (): string => (send.mock.calls[0] as unknown as [{ text: string }])[0].text;

describe('GET /api/error-digest tagged reports and the cap line', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    store.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(RUN_AT));
    vi.stubEnv('CRON_SECRET', SECRET);
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    sscan.mockResolvedValue(['0', [`r1:${FP_REAL}`, `r1:${FP_FOREIGN}`, `r1:${FP_CRAWLER}`]]);
    seed(FP_REAL, 'real failure');
    seed(FP_FOREIGN, 'java object is gone', 'foreign');
    seed(FP_CRAWLER, 'crawler chunk failure', 'crawler');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('lists only the untagged fingerprint and counts the tagged ones in one line', async () => {
    await run();
    const text = mailText();
    expect(text).toContain(FP_REAL);
    expect(text).not.toContain(FP_FOREIGN);
    expect(text).not.toContain(FP_CRAWLER);
    expect(text).toContain('2 fingerprints from foreign stacks or crawlers were not listed');
  });

  it('sends no mail when every fingerprint is tagged', async () => {
    sscan.mockResolvedValue(['0', [`r1:${FP_FOREIGN}`, `r1:${FP_CRAWLER}`]]);
    const res = await run();
    expect(send).not.toHaveBeenCalled();
    const body = (await res.json()) as { data: { flagged: number; mailed: boolean } };
    expect(body.data).toMatchObject({ flagged: 0, mailed: false });
  });

  it('adds one cap line to the mail when the cap marker exists', async () => {
    store.set(`errcap:${DAY}`, 7);
    await run();
    const lines = mailText()
      .split('\n')
      .filter((line) => line.includes('daily report cap'));
    expect(lines).toHaveLength(1);
  });

  it('mails the cap line alone when the cap was reached and nothing else is flagged', async () => {
    sscan.mockResolvedValue(['0', []]);
    store.set(`errcap:${DAY}`, 7);
    await run();
    expect(send).toHaveBeenCalledOnce();
    expect(mailText()).toContain('daily report cap');
  });

  it('adds no cap line without the marker', async () => {
    await run();
    expect(mailText()).not.toContain('daily report cap');
  });
});
