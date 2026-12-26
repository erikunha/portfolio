import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import * as outbox from './outbox';
import { retryPendingContacts } from './retry';
import { CONTACT_REQUEST_BUDGET_MS, type SubmitOutcome, submitContact } from './submit';

vi.mock('@upstash/redis', () => ({ Redis: { fromEnv: () => redis } }));

const START = Date.parse('2026-12-12T12:00:00.000Z');
const HOUR = 60 * 60 * 1_000;
const WINDOW = 24 * HOUR;
const LATE_SAVE_MS = 2_500;
const LATE_QUEUE_MS = 3_500;
const ID = 'message-id';
const MESSAGE = { name: 'Visitor', email: 'visitor@example.com', message: 'Hello there' };
const DRAIN_RUNS = 6;
const DRAIN_GAP = 13 * HOUR;

type Save = 'ok' | 'fails' | 'late';
type Send = 'accepts' | 'refuses' | 'reply-lost' | 'silent';
type Queue = 'ok' | 'full' | 'fails' | 'reply-lost' | 'late' | 'unreachable';
type Provider = 'accepts' | 'refuses';

interface Faults {
  save?: Save;
  send?: Send;
  queue?: Queue;
  cleanup?: 'fails';
}

type Step =
  | { submit: Faults; at?: number }
  | { job: Provider; at: number; repeatWhile?: 'sending' | 'reading'; repeat?: Faults };

interface Stored {
  record: boolean;
  pending: boolean;
  failures: number;
  gaveUp: boolean;
}

const mails: number[] = [];

function onTheFakeClock(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

function resendAccepts(): void {
  const last = mails.at(-1);
  if (last === undefined || Date.now() - last >= WINDOW) mails.push(Date.now());
}

async function send(behaviour: Send, timeoutMs: number): Promise<boolean> {
  if (behaviour === 'silent') await onTheFakeClock(timeoutMs);
  if (behaviour === 'accepts' || behaviour === 'reply-lost') resendAccepts();
  return behaviour === 'accepts';
}

async function enqueue(behaviour: Queue, msgId: string, queuedAt: string): Promise<boolean> {
  if (behaviour === 'full') return outbox.requeuePendingContact(msgId, queuedAt);
  if (behaviour === 'fails' || behaviour === 'unreachable') throw new Error('queue refused');
  if (behaviour === 'late') await onTheFakeClock(LATE_QUEUE_MS);
  const admitted = await outbox.enqueueContact(msgId, queuedAt);
  if (behaviour === 'reply-lost') throw new Error('queue reply lost');
  return admitted;
}

async function submit({ save = 'ok', send: sending = 'accepts', queue = 'ok', cleanup }: Faults) {
  const running = submitContact(
    { msgId: ID, requestId: 'run', ...MESSAGE, deadlineMs: Date.now() + CONTACT_REQUEST_BUDGET_MS },
    {
      saveMessage: async (msgId, payload) => {
        if (save === 'fails') throw new Error('save refused');
        if (save === 'late') await onTheFakeClock(LATE_SAVE_MS);
        await outbox.saveContactMessage(msgId, payload);
      },
      discardUnlessPending: outbox.discardContactMessageUnlessPending,
      enqueue: (msgId, queuedAt) => enqueue(queue, msgId, queuedAt),
      requeueIfPending: async (msgId, queuedAt) => {
        if (queue === 'unreachable') throw new Error('queue unreachable');
        return outbox.requeuePendingContact(msgId, queuedAt);
      },
      clearPending: async (msgId) => {
        if (cleanup === 'fails') throw new Error('cleanup refused');
        await outbox.removePendingContact(msgId);
      },
      deliver: (_msgId, _payload, _requestId, timeoutMs) => send(sending, timeoutMs),
      now: Date.now,
      allowUnstoredSend: async () => true,
      log: { warn: vi.fn(), error: vi.fn() },
    },
  );
  await vi.runAllTimersAsync();
  return running;
}

async function job(
  step: Extract<Step, { job: Provider }>,
  answers: SubmitOutcome[],
): Promise<void> {
  let repeated = false;
  const repeatWhile = async (moment: 'sending' | 'reading') => {
    if (repeated || step.repeatWhile !== moment) return;
    repeated = true;
    answers.push(await submit(step.repeat ?? {}));
  };
  await retryPendingContacts(Date.now, {
    requestId: 'job',
    getPendingIds: outbox.getPendingContactIds,
    getQueuedAt: outbox.getContactQueuedAt,
    getMessage: async (msgId) => {
      const message = await outbox.getContactMessage(msgId);
      await repeatWhile('reading');
      return message;
    },
    getFailures: outbox.getContactFailures,
    recordFailure: outbox.recordContactFailure,
    giveUp: outbox.giveUpContact,
    dropOrphan: outbox.dropOrphanContact,
    removePending: outbox.removePendingContact,
    deliver: async () => {
      await repeatWhile('sending');
      return send(step.job, 0);
    },
    log: { warn: vi.fn(), error: vi.fn() },
  });
}

async function stored(): Promise<Stored> {
  return {
    record: (await redis.exists(outbox.contactMessageKey(ID))) === 1,
    pending: (await outbox.getContactQueuedAt(ID)) !== null,
    failures: await outbox.getContactFailures(ID),
    gaveUp: (await outbox.countContactGiveUps()) === 1,
  };
}

async function play(steps: readonly Step[]): Promise<SubmitOutcome[]> {
  const answers: SubmitOutcome[] = [];
  for (const step of steps) {
    if (step.at !== undefined) vi.setSystemTime(START + step.at);
    if ('submit' in step) answers.push(await submit(step.submit));
    else await job(step, answers);
  }
  return answers;
}

const state = (record: boolean, pending = false, failures = 0, gaveUp = false): Stored => ({
  record,
  pending,
  failures,
  gaveUp,
});
const NOTHING = state(false);
const KEPT = state(true);
const WAITING = state(true, true);
const GIVEN_UP = state(true, false, 0, true);

const failed: Step = { submit: { send: 'refuses' } };
const failingRuns: Step[] = [1, 2, 3, 4].map((hour) => ({ job: 'refuses', at: hour * HOUR }));

interface Row {
  order: string;
  steps: Step[];
  answers: SubmitOutcome[];
  mails: number;
  stored: Stored;
}

const row = (
  order: string,
  steps: Step[],
  answers: SubmitOutcome[],
  mailCount: number,
  kept: Stored,
): Row => ({ order, steps, answers, mails: mailCount, stored: kept });

const ROWS: Row[] = [
  row('everything answers', [{ submit: {} }], ['sent'], 1, KEPT),
  row('save fails, send accepts', [{ submit: { save: 'fails' } }], ['sent'], 1, NOTHING),
  row('save lands late, send accepts', [{ submit: { save: 'late' } }], ['sent'], 1, KEPT),
  row('send refused, job sends', [failed, { job: 'accepts', at: HOUR }], ['queued'], 1, KEPT),
  row(
    'send accepted and its reply lost, job sends under the same key',
    [{ submit: { send: 'reply-lost' } }, { job: 'accepts', at: HOUR }],
    ['queued'],
    1,
    KEPT,
  ),
  row(
    'send silent, job sends',
    [{ submit: { send: 'silent' } }, { job: 'accepts', at: HOUR }],
    ['queued'],
    1,
    KEPT,
  ),
  row(
    'save fails and send refused',
    [{ submit: { save: 'fails', send: 'refuses' } }],
    ['storage_failed'],
    0,
    NOTHING,
  ),
  row(
    'save lands after the queue was tried',
    [{ submit: { save: 'late', send: 'refuses' } }],
    ['storage_failed'],
    0,
    KEPT,
  ),
  row(
    'save lands while the send is still silent, job sends',
    [{ submit: { save: 'late', send: 'silent' } }, { job: 'accepts', at: HOUR }],
    ['queued'],
    1,
    KEPT,
  ),
  row(
    'queue full',
    [{ submit: { send: 'refuses', queue: 'full' } }],
    ['outbox_failed'],
    0,
    NOTHING,
  ),
  row(
    'queue refuses the write',
    [{ submit: { send: 'refuses', queue: 'fails' } }],
    ['outbox_failed'],
    0,
    NOTHING,
  ),
  row(
    'queue reply lost after the write, job sends',
    [{ submit: { send: 'refuses', queue: 'reply-lost' } }, { job: 'accepts', at: HOUR }],
    ['queued'],
    1,
    KEPT,
  ),
  row(
    'queue write lands after the answer, job sends',
    [{ submit: { send: 'refuses', queue: 'late' } }, { job: 'accepts', at: HOUR }],
    ['outbox_failed'],
    1,
    KEPT,
  ),
  row(
    'queue unreachable',
    [{ submit: { send: 'refuses', queue: 'unreachable' } }],
    ['outbox_failed'],
    0,
    KEPT,
  ),
  row('job fails every time', [failed, ...failingRuns], ['queued'], 0, GIVEN_UP),
  row(
    'job fails once and the next run is past the window',
    [failed, { job: 'refuses', at: HOUR }, { job: 'accepts', at: WINDOW }],
    ['queued'],
    0,
    GIVEN_UP,
  ),
  row(
    'every job run is missed for days',
    [failed, { job: 'accepts', at: 4 * WINDOW }],
    ['queued'],
    1,
    KEPT,
  ),
  row(
    'repeat at the end of the window, job after it',
    [failed, { ...failed, at: WINDOW - 1 }, { job: 'accepts', at: WINDOW + 11 * HOUR }],
    ['queued', 'queued'],
    1,
    KEPT,
  ),
  row(
    'repeat after a failed run, job past the first window',
    [
      failed,
      { job: 'refuses', at: HOUR },
      { ...failed, at: WINDOW - 1 },
      { job: 'accepts', at: WINDOW + HOUR },
    ],
    ['queued', 'queued'],
    1,
    KEPT,
  ),
  row(
    'repeat of an entry with no attempt left, before the job drops it',
    [failed, ...failingRuns.slice(0, 3), { ...failed, at: 4 * HOUR }],
    ['queued', 'queued'],
    0,
    WAITING,
  ),
  row(
    'repeat between the job reading an entry and giving it up',
    [
      failed,
      ...failingRuns.slice(0, 3),
      { job: 'refuses', at: 4 * HOUR, repeatWhile: 'reading', repeat: { send: 'refuses' } },
      { job: 'accepts', at: 5 * HOUR },
    ],
    ['queued', 'queued'],
    1,
    KEPT,
  ),
  row(
    'repeat queued while the job send is failing',
    [
      failed,
      { job: 'refuses', at: HOUR, repeatWhile: 'sending', repeat: { send: 'refuses' } },
      { job: 'accepts', at: 4 * WINDOW },
    ],
    ['queued', 'queued'],
    1,
    KEPT,
  ),
  row(
    'repeat delivered while the job send is failing',
    [failed, { job: 'refuses', at: HOUR, repeatWhile: 'sending', repeat: {} }],
    ['queued', 'sent'],
    1,
    KEPT,
  ),
  row(
    'repeat delivered after the job gave up',
    [failed, ...failingRuns, { submit: {}, at: 5 * HOUR }],
    ['queued', 'sent'],
    1,
    KEPT,
  ),
  row(
    'repeat queued after the job gave up stays counted until it is sent',
    [failed, ...failingRuns, { ...failed, at: 5 * HOUR }],
    ['queued', 'queued'],
    0,
    state(true, true, 0, true),
  ),
  row(
    'repeat queued after the job gave up, job sends',
    [failed, ...failingRuns, { ...failed, at: 5 * HOUR }, { job: 'accepts', at: 6 * HOUR }],
    ['queued', 'queued'],
    1,
    KEPT,
  ),
  row(
    'repeat refused by a full queue keeps the entry already waiting',
    [failed, { submit: { send: 'refuses', queue: 'full' }, at: HOUR }],
    ['queued', 'queued'],
    0,
    WAITING,
  ),
  row(
    'repeat whose queue write fails still renews the waiting entry',
    [failed, ...failingRuns.slice(0, 1), { submit: { send: 'refuses', queue: 'fails' } }],
    ['queued', 'queued'],
    0,
    WAITING,
  ),
  row(
    'repeat that cannot reach the queue promises nothing',
    [failed, { submit: { send: 'refuses', queue: 'unreachable' }, at: HOUR }],
    ['queued', 'outbox_failed'],
    0,
    WAITING,
  ),
  row(
    'delivered but the cleanup fails, job sends under the same key',
    [failed, { submit: { cleanup: 'fails' }, at: HOUR }, { job: 'accepts', at: 2 * HOUR }],
    ['queued', 'sent'],
    1,
    KEPT,
  ),
];

beforeEach(async () => {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: START });
  redis.recover();
  await redis.flushall();
  mails.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('contact delivery across the orders of save, send, queue, job and repeat', () => {
  it.each(ROWS)('$order', async (expected) => {
    expect(await play(expected.steps)).toEqual(expected.answers);
    expect(mails).toHaveLength(expected.mails);
    expect(await stored()).toEqual(expected.stored);
  });
});

const SAVES: Save[] = ['ok', 'fails', 'late'];
const SENDS: Send[] = ['accepts', 'refuses', 'reply-lost', 'silent'];
const QUEUES: Queue[] = ['ok', 'full', 'fails', 'reply-lost', 'late', 'unreachable'];
const REPEATS = { none: null, 'at once': 0, 'at the end of the window': WINDOW - 1 };

const submissions = SAVES.flatMap((save) =>
  SENDS.flatMap((sending) => QUEUES.map((queue) => ({ save, send: sending, queue }))),
);

async function drain(provider: Provider): Promise<void> {
  for (let run = 0; run < DRAIN_RUNS; run++) {
    vi.setSystemTime(Date.now() + DRAIN_GAP);
    await job({ job: provider, at: 0 }, []);
  }
}

async function brokenPromise(
  faults: Faults,
  repeatAt: number | null,
  provider: Provider,
): Promise<string | null> {
  await redis.flushall();
  mails.length = 0;
  vi.setSystemTime(START);
  const answers = [await submit(faults)];
  if (repeatAt !== null) {
    vi.setSystemTime(Math.max(Date.now(), START + repeatAt));
    answers.push(await submit(faults));
  }
  await drain(provider);
  const { pending, gaveUp } = await stored();
  const promised = answers.some((answer) => answer === 'sent' || answer === 'queued');
  const kept = !promised || mails.length > 0 || (provider === 'refuses' && gaveUp);
  if (kept && !(promised && pending)) return null;
  return `${JSON.stringify(faults)} answered ${answers.join(', ')} with ${mails.length} mails`;
}

describe('a sent or queued answer never ends with no email and nothing to show for it', () => {
  it.each(
    Object.entries(REPEATS).flatMap(([repeat, repeatAt]) =>
      (['accepts', 'refuses'] as const).map((provider) => ({ repeat, repeatAt, provider })),
    ),
  )(
    'holds for every save, send and queue fault, repeat $repeat, job $provider',
    async ({ repeatAt, provider }) => {
      const broken: string[] = [];
      for (const faults of submissions) {
        const failure = await brokenPromise(faults, repeatAt, provider);
        if (failure) broken.push(failure);
      }

      expect(broken).toEqual([]);
    },
  );
});
