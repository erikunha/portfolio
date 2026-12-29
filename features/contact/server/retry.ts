import { CONTACT_MAX_RETRY_ATTEMPTS, type ContactMessage, isContactRetryExpired } from './outbox';

const DROP_REASON = { expired: 'expired', exhausted: 'exhausted' } as const;
type DropReason = (typeof DROP_REASON)[keyof typeof DROP_REASON];

const STEP = { done: 'done', deferred: 'deferred' } as const;
type Step = (typeof STEP)[keyof typeof STEP];

const MAX_DURATION_MS = 60_000;
const SEND_TIMEOUT_MS = 10_000;
const SAFETY_MARGIN_MS = 10_000;
export const RUN_BUDGET_MS = MAX_DURATION_MS - SAFETY_MARGIN_MS;
const RETRY_START_DEADLINE_MS = RUN_BUDGET_MS - SEND_TIMEOUT_MS;

export interface RetryCounts {
  sent: number;
  failed: number;
  expired: number;
  exhausted: number;
}

export interface RetryDeps {
  requestId: string;
  getPendingIds: () => Promise<string[]>;
  getQueuedAt: (msgId: string) => Promise<number | null>;
  getMessage: (msgId: string) => Promise<ContactMessage | null>;
  getFailures: (msgId: string) => Promise<number>;
  recordFailure: (msgId: string, queuedAt: number) => Promise<boolean>;
  giveUp: (msgId: string, queuedAt: number) => Promise<boolean>;
  dropOrphan: (msgId: string, queuedAt: number) => Promise<boolean>;
  removePending: (msgId: string) => Promise<void>;
  deliver: (msgId: string, message: ContactMessage, requestId: string) => Promise<boolean>;
  log: {
    warn: (message: string, fields: Record<string, unknown>) => void;
    error: (message: string, fields: Record<string, unknown>) => void;
  };
}

interface RetryRun {
  deps: RetryDeps;
  now: () => number;
  startedAt: number;
  counts: RetryCounts;
}

function recordDrop(run: RetryRun, msgId: string, reason: DropReason): void {
  const { requestId, log } = run.deps;
  run.counts[reason]++;
  log.warn('contact retry dropped', { requestId, msgId, reason });
}

function dropReason(failures: number, queuedAt: number, nowMs: number): DropReason | null {
  if (failures === 0) return null;
  if (isContactRetryExpired(queuedAt, nowMs)) return DROP_REASON.expired;
  return failures >= CONTACT_MAX_RETRY_ATTEMPTS ? DROP_REASON.exhausted : null;
}

const deadlineReached = (run: RetryRun) => run.now() - run.startedAt >= RETRY_START_DEADLINE_MS;

function startRead<T>(read: () => Promise<T>): () => Promise<T> {
  const pending = (async () => read())();
  pending.catch(() => undefined);
  return () => pending;
}

async function retryOne(run: RetryRun, msgId: string): Promise<Step> {
  const { deps, counts } = run;
  const queuedAt = await deps.getQueuedAt(msgId);
  if (queuedAt === null) return STEP.done;
  const readMessage = startRead(() => deps.getMessage(msgId));
  const readFailures = startRead(() => deps.getFailures(msgId));
  const message = await readMessage();
  if (!message) {
    if (await deps.dropOrphan(msgId, queuedAt)) recordDrop(run, msgId, DROP_REASON.expired);
    return STEP.done;
  }
  const reason = dropReason(await readFailures(), queuedAt, run.now());
  if (reason) {
    if (await deps.giveUp(msgId, queuedAt)) recordDrop(run, msgId, reason);
    return STEP.done;
  }
  if (deadlineReached(run)) return STEP.deferred;
  if (await deps.deliver(msgId, message, deps.requestId)) {
    await deps.removePending(msgId);
    counts.sent++;
  } else {
    await deps.recordFailure(msgId, queuedAt);
    counts.failed++;
  }
  return STEP.done;
}

export async function retryPendingContacts(
  now: () => number,
  deps: RetryDeps,
): Promise<RetryCounts> {
  const { requestId, log } = deps;
  const startedAt = now();
  const counts: RetryCounts = { sent: 0, failed: 0, expired: 0, exhausted: 0 };
  const pendingIds = await deps.getPendingIds();
  const run: RetryRun = { deps, now, startedAt, counts };

  const logDeadline = (remaining: number) =>
    log.warn('contact retry deadline reached', { requestId, remaining });

  for (const [index, msgId] of pendingIds.entries()) {
    const remaining = pendingIds.length - index;
    if (deadlineReached(run)) {
      logDeadline(remaining);
      break;
    }
    try {
      if ((await retryOne(run, msgId)) === STEP.deferred) {
        logDeadline(remaining);
        break;
      }
    } catch {
      log.error('contact retry failed', { requestId, msgId });
      counts.failed++;
    }
  }

  return counts;
}
