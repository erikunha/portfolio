import type { ContactStore } from './contact-store.contract';
import {
  CONTACT_DISCARD,
  CONTACT_GAVE_UP,
  CONTACT_OUTBOX_MAX,
  type ContactMessage,
  isContactRetryExpired,
} from './outbox';

const INITIAL_ATTEMPTS = 0;
const ATTEMPT_INCREMENT = 1;
const ADMISSION_INPUT_ERROR = 'contact outbox admission needs an id and a readable receivedAt';
const ADMISSION_MISSING_ERROR = 'contact outbox admission refused: the message is not stored';

export interface FakeContactStore {
  store: ContactStore;
  forgetMessage: (msgId: string) => void;
}

function keepFirstArrival(
  messages: Map<string, string>,
  msgId: string,
  payload: ContactMessage,
): void {
  const raw = messages.get(msgId);
  const stored = raw === undefined ? null : (JSON.parse(raw) as ContactMessage);
  const now = Date.parse(payload.receivedAt);
  if (stored && !isContactRetryExpired(Date.parse(stored.receivedAt), now)) return;
  messages.set(msgId, JSON.stringify(payload));
}

export function createFakeContactStore(): FakeContactStore {
  const messages = new Map<string, string>();
  const scores = new Map<string, number>();
  const attempts = new Map<string, number>();
  const givenUp = new Set<string>();

  const store: ContactStore = {
    saveMessage: async (msgId, payload) => keepFirstArrival(messages, msgId, payload),
    getMessage: async (msgId) => {
      const raw = messages.get(msgId);
      return raw === undefined ? null : (JSON.parse(raw) as ContactMessage);
    },
    enqueue: async (msgId, receivedAt) => {
      const score = Date.parse(receivedAt);
      if (!msgId || !Number.isFinite(score)) throw new RangeError(ADMISSION_INPUT_ERROR);
      if (!messages.has(msgId)) throw new Error(ADMISSION_MISSING_ERROR);
      if (scores.has(msgId)) return true;
      if (scores.size >= CONTACT_OUTBOX_MAX) return false;
      attempts.set(msgId, INITIAL_ATTEMPTS);
      scores.set(msgId, score);
      return true;
    },
    isQueued: async (msgId) => scores.has(msgId),
    discardUnlessPending: async (msgId) => {
      if (scores.has(msgId)) return CONTACT_DISCARD.pending;
      if (!givenUp.has(msgId)) messages.delete(msgId);
      return CONTACT_DISCARD.discarded;
    },
    getPendingIds: async () =>
      [...scores.entries()]
        .sort(([idA, scoreA], [idB, scoreB]) => scoreA - scoreB || (idA < idB ? -1 : 1))
        .map(([msgId]) => msgId),
    getAttempts: async (msgId) => attempts.get(msgId) ?? INITIAL_ATTEMPTS,
    incrementAttempts: async (msgId) => {
      const next = (attempts.get(msgId) ?? INITIAL_ATTEMPTS) + ATTEMPT_INCREMENT;
      attempts.set(msgId, next);
      return next;
    },
    releaseAttempt: async (msgId, reserved) => {
      if (attempts.get(msgId) !== reserved) return false;
      attempts.set(msgId, reserved - ATTEMPT_INCREMENT);
      return true;
    },
    removePending: async (msgId, outcome) => {
      scores.delete(msgId);
      attempts.delete(msgId);
      if (outcome === CONTACT_GAVE_UP) givenUp.add(msgId);
      else givenUp.delete(msgId);
    },
  };

  return {
    store,
    forgetMessage: (msgId) => {
      messages.delete(msgId);
    },
  };
}
