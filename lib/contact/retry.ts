import { CONTACT_MAX_RETRY_ATTEMPTS, type ContactMessage, isContactRetryExpired } from './outbox';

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
  removePending: (msgId: string) => Promise<void>;
  deliver: (msgId: string, message: ContactMessage, requestId: string) => Promise<boolean>;
  log: {
    warn: (message: string, fields: Record<string, unknown>) => void;
    error: (message: string, fields: Record<string, unknown>) => void;
  };
}

export async function retryPendingContacts(
  now: () => number,
  deps: RetryDeps,
): Promise<RetryCounts> {
  const { requestId, log } = deps;
  const startedAt = now();
  const counts: RetryCounts = { sent: 0, failed: 0, expired: 0, exhausted: 0 };
  const pendingIds = await deps.getPendingIds();

  const drop = async (msgId: string, reason: DropReason): Promise<Step> => {
    await deps.removePending(msgId);
    counts[reason]++;
    log.warn('contact retry dropped', { requestId, msgId, reason });
    return STEP.done;
  };

  const deadlineReached = () => now() - startedAt >= RETRY_START_DEADLINE_MS;

  const releaseReservation = async (msgId: string, reserved: number): Promise<void> => {
    try {
      await deps.releaseAttempt(msgId, reserved);
    } catch {
      log.error('contact retry release failed', { requestId, msgId });
      counts.releaseFailed = (counts.releaseFailed ?? 0) + 1;
    }
  };

  const holdBack = async (
    msgId: string,
    message: ContactMessage,
    reserved?: number,
  ): Promise<Step | null> => {
    if (isContactRetryExpired(Date.parse(message.receivedAt), now())) {
      return drop(msgId, DROP_REASON.expired);
    }
    if (!deadlineReached()) return null;
    if (reserved !== undefined) await releaseReservation(msgId, reserved);
    return STEP.deferred;
  };

  const retryOne = async (msgId: string): Promise<Step> => {
    const message = await deps.getMessage(msgId);
    if (!message) return drop(msgId, DROP_REASON.expired);
    const beforeRead = await holdBack(msgId, message);
    if (beforeRead) return beforeRead;
    if ((await deps.getAttempts(msgId)) >= CONTACT_MAX_RETRY_ATTEMPTS) {
      return drop(msgId, DROP_REASON.exhausted);
    }
    const beforeReserve = await holdBack(msgId, message);
    if (beforeReserve) return beforeReserve;
    const reserved = await deps.incrementAttempts(msgId);
    if (reserved > CONTACT_MAX_RETRY_ATTEMPTS) return drop(msgId, DROP_REASON.exhausted);
    const beforeSend = await holdBack(msgId, message, reserved);
    if (beforeSend) return beforeSend;
    if (await deps.deliver(msgId, message, requestId)) {
      await deps.removePending(msgId);
      counts.sent++;
    } else {
      counts.failed++;
    }
    return STEP.done;
  };

  const logDeadline = (remaining: number) =>
    log.warn('contact retry deadline reached', { requestId, remaining });

  for (const [index, msgId] of pendingIds.entries()) {
    const remaining = pendingIds.length - index;
    if (deadlineReached()) {
      logDeadline(remaining);
      break;
    }
    try {
      if ((await retryOne(msgId)) === STEP.deferred) {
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
