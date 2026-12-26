import { withTimeout } from '@/lib/http/with-timeout';
import { CONTACT_DISCARD, type ContactDiscard, type ContactMessage } from './outbox';

export type SubmitOutcome = 'sent' | 'queued' | 'storage_failed' | 'outbox_failed';

export interface SubmitInput {
  msgId: string;
  requestId: string;
  name: string;
  email: string;
  message: string;
  deadlineMs: number;
}

export interface SubmitDeps {
  saveMessage: (msgId: string, payload: ContactMessage) => Promise<void>;
  discardUnlessPending: (msgId: string) => Promise<ContactDiscard>;
  enqueue: (msgId: string, receivedAt: string) => Promise<boolean>;
  isQueued: (msgId: string) => Promise<boolean>;
  deliver: (
    msgId: string,
    payload: ContactMessage,
    requestId: string,
    timeoutMs: number,
  ) => Promise<boolean>;
  now: () => number;
  allowUnstoredSend: () => Promise<boolean>;
  log: {
    warn: (message: string, fields: Record<string, unknown>) => void;
    error: (message: string, fields: Record<string, unknown>) => void;
  };
}

export const CONTACT_REQUEST_BUDGET_MS = 18_000;
const SAVE_DEADLINE_MS = 2_000;
const SEND_DEADLINE_MS = 10_000;
const QUEUE_DEADLINE_MS = 3_000;

const QUEUE_STATE = { queued: 'queued', absent: 'absent', unknown: 'unknown' } as const;
type QueueState = (typeof QUEUE_STATE)[keyof typeof QUEUE_STATE];

async function queueForRetry(
  msgId: string,
  requestId: string,
  receivedAt: string,
  deps: SubmitDeps,
): Promise<QueueState> {
  try {
    if (await deps.enqueue(msgId, receivedAt)) return QUEUE_STATE.queued;
    deps.log.warn('contact outbox full', { requestId, msgId });
    return QUEUE_STATE.absent;
  } catch {
    deps.log.error('contact outbox write failed', { requestId, msgId });
  }
  try {
    return (await deps.isQueued(msgId)) ? QUEUE_STATE.queued : QUEUE_STATE.absent;
  } catch {
    deps.log.error('contact outbox state unknown', { requestId, msgId });
    return QUEUE_STATE.unknown;
  }
}

async function queueOrDiscard(
  msgId: string,
  requestId: string,
  receivedAt: string,
  deps: SubmitDeps,
): Promise<SubmitOutcome> {
  const queueState = await queueForRetry(msgId, requestId, receivedAt, deps);
  if (queueState === QUEUE_STATE.queued) return 'queued';
  if (queueState === QUEUE_STATE.unknown) return 'outbox_failed';

  try {
    if ((await deps.discardUnlessPending(msgId)) === CONTACT_DISCARD.pending) return 'queued';
  } catch {
    deps.log.error('contact message cleanup failed', { requestId, msgId });
  }
  return 'outbox_failed';
}

async function sendInTime(
  input: SubmitInput,
  payload: ContactMessage,
  deps: SubmitDeps,
): Promise<boolean> {
  const { msgId, requestId, deadlineMs } = input;
  const timeoutMs = Math.min(SEND_DEADLINE_MS, deadlineMs - deps.now() - QUEUE_DEADLINE_MS);
  return timeoutMs > 0 && deps.deliver(msgId, payload, requestId, timeoutMs);
}

async function queueWithinDeadline(
  msgId: string,
  requestId: string,
  receivedAt: string,
  deps: SubmitDeps,
): Promise<SubmitOutcome> {
  try {
    return await withTimeout(
      () => queueOrDiscard(msgId, requestId, receivedAt, deps),
      QUEUE_DEADLINE_MS,
    );
  } catch {
    deps.log.error('contact outbox deadline reached', { requestId, msgId });
    return 'outbox_failed';
  }
}

export async function submitContact(input: SubmitInput, deps: SubmitDeps): Promise<SubmitOutcome> {
  const { msgId, requestId, name, email, message } = input;
  const payload: ContactMessage = {
    name,
    email,
    message,
    receivedAt: new Date(deps.now()).toISOString(),
  };

  let stored = true;
  try {
    await withTimeout(() => deps.saveMessage(msgId, payload), SAVE_DEADLINE_MS);
  } catch {
    stored = false;
    deps.log.error('KV write failed', { requestId, msgId });
  }

  if (!stored && !(await deps.allowUnstoredSend())) return 'storage_failed';
  if (await sendInTime(input, payload, deps)) {
    if (!stored) deps.log.warn('contact sent without storage', { requestId, msgId });
    return 'sent';
  }

  const outcome = await queueWithinDeadline(msgId, requestId, payload.receivedAt, deps);
  return stored || outcome === 'queued' ? outcome : 'storage_failed';
}
