import { CONTACT_DISCARD, type ContactDiscard, type ContactMessage } from './outbox';

export type SubmitOutcome = 'sent' | 'queued' | 'storage_failed' | 'outbox_failed';

export interface SubmitInput {
  msgId: string;
  requestId: string;
  name: string;
  email: string;
  message: string;
}

export interface SubmitDeps {
  saveMessage: (msgId: string, payload: ContactMessage) => Promise<void>;
  discardUnlessPending: (msgId: string) => Promise<ContactDiscard>;
  enqueue: (msgId: string, receivedAt: string) => Promise<boolean>;
  isQueued: (msgId: string) => Promise<boolean>;
  deliver: (msgId: string, payload: ContactMessage, requestId: string) => Promise<boolean>;
  now: () => number;
  log: {
    warn: (message: string, fields: Record<string, unknown>) => void;
    error: (message: string, fields: Record<string, unknown>) => void;
  };
}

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

export async function submitContact(input: SubmitInput, deps: SubmitDeps): Promise<SubmitOutcome> {
  const { msgId, requestId, name, email, message } = input;
  const payload: ContactMessage = {
    name,
    email,
    message,
    receivedAt: new Date(deps.now()).toISOString(),
  };

  try {
    await deps.saveMessage(msgId, payload);
  } catch {
    deps.log.error('KV write failed', { requestId, msgId });
    return 'storage_failed';
  }

  if (await deps.deliver(msgId, payload, requestId)) return 'sent';

  const queueState = await queueForRetry(msgId, requestId, payload.receivedAt, deps);
  if (queueState === QUEUE_STATE.queued) return 'queued';
  if (queueState === QUEUE_STATE.unknown) return 'outbox_failed';

  try {
    if ((await deps.discardUnlessPending(msgId)) === CONTACT_DISCARD.pending) return 'queued';
  } catch {
    deps.log.error('contact message cleanup failed', { requestId, msgId });
  }
  return 'outbox_failed';
}
