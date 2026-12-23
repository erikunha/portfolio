import {
  CONTACT_GAVE_UP,
  CONTACT_MAX_RETRY_ATTEMPTS,
  type ContactMessage,
  isContactRetryExpired,
} from './outbox';

const DROP_REASON = { expired: 'expired', exhausted: 'exhausted' } as const;
type DropReason = (typeof DROP_REASON)[keyof typeof DROP_REASON];

const STEP = { done: 'done', deferred: 'deferred' } as const;
type Step = (typeof STEP)[keyof typeof STEP];

const MAX_DURATION_MS = 60_000;
const SEND_TIMEOUT_MS = 10_000;
const SAFETY_MARGIN_MS = 10_000;
const RETRY_START_DEADLINE_MS = MAX_DURATION_MS - SEND_TIMEOUT_MS - SAFETY_MARGIN_MS;

export interface RetryCounts {
  sent: number;
  failed: number;
  expired: number;
  exhausted: number;
  releaseFailed?: number;
}

export interface RetryDeps {
  requestId: string;
  getPendingIds: () => Promise<string[]>;
  getMessage: (msgId: string) => Promise<ContactMessage | null>;
  getAttempts: (msgId: string) => Promise<number>;
  incrementAttempts: (msgId: string) => Promise<number>;
  releaseAttempt: (msgId: string, reserved: number) => Promise<boolean>;
  removePending: (msgId: string, outcome?: typeof CONTACT_GAVE_UP) => Promise<void>;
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

function recordDrop(run: RetryRun, msgId: string, reason: DropReason): Step {
  const { requestId, log } = run.deps;
  run.counts[reason]++;
  log.warn('contact retry dropped', { requestId, msgId, reason });
  return STEP.done;
}

async function giveUp(run: RetryRun, msgId: string, reason: DropReason): Promise<Step> {
  await run.deps.removePending(msgId, CONTACT_GAVE_UP);
  return recordDrop(run, msgId, reason);
}

async function dropOrphan(run: RetryRun, msgId: string): Promise<Step> {
  await run.deps.removePending(msgId);
  return recordDrop(run, msgId, DROP_REASON.expired);
}

const deadlineReached = (run: RetryRun) => run.now() - run.startedAt >= RETRY_START_DEADLINE_MS;

async function releaseReservation(run: RetryRun, msgId: string, reserved: number): Promise<void> {
  const { requestId, log } = run.deps;
  try {
    await run.deps.releaseAttempt(msgId, reserved);
  } catch {
    log.error('contact retry release failed', { requestId, msgId });
    run.counts.releaseFailed = (run.counts.releaseFailed ?? 0) + 1;
  }
}

async function holdBack(
  run: RetryRun,
  msgId: string,
  message: ContactMessage,
  reserved?: number,
): Promise<Step | null> {
  if (isContactRetryExpired(Date.parse(message.receivedAt), run.now())) {
    return giveUp(run, msgId, DROP_REASON.expired);
  }
  if (!deadlineReached(run)) return null;
  if (reserved !== undefined) await releaseReservation(run, msgId, reserved);
  return STEP.deferred;
}

async function retryOne(run: RetryRun, msgId: string): Promise<Step> {
  const { deps, counts } = run;
  const message = await deps.getMessage(msgId);
  if (!message) return dropOrphan(run, msgId);
  const beforeRead = await holdBack(run, msgId, message);
  if (beforeRead) return beforeRead;
  if ((await deps.getAttempts(msgId)) >= CONTACT_MAX_RETRY_ATTEMPTS) {
    return giveUp(run, msgId, DROP_REASON.exhausted);
  }
  const beforeReserve = await holdBack(run, msgId, message);
  if (beforeReserve) return beforeReserve;
  const reserved = await deps.incrementAttempts(msgId);
  if (reserved > CONTACT_MAX_RETRY_ATTEMPTS) {
    return giveUp(run, msgId, DROP_REASON.exhausted);
  }
  const beforeSend = await holdBack(run, msgId, message, reserved);
  if (beforeSend) return beforeSend;
  if (await deps.deliver(msgId, message, deps.requestId)) {
    await deps.removePending(msgId);
    counts.sent++;
  } else {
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
