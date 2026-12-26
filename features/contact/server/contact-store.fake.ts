import { MS_PER_SECOND } from '@/lib/time/time';
import type { ContactStore } from './contact-store.contract';
import {
  CONTACT_DISCARD,
  CONTACT_MESSAGE_TTL_SECONDS,
  CONTACT_OUTBOX_MAX,
  type ContactMessage,
} from './outbox';

const NO_FAILURES = 0;
const FAILURE_INCREMENT = 1;
const ADMISSION_INPUT_ERROR = 'contact outbox admission needs an id and a readable receivedAt';
const ADMISSION_MISSING_ERROR = 'contact outbox admission refused: the message is not stored';

export interface FakeContactStore {
  store: ContactStore;
  forgetMessage: (msgId: string) => void;
}

type SubmitSide = Pick<
  ContactStore,
  'saveMessage' | 'discardUnlessPending' | 'enqueue' | 'requeueIfPending'
>;
type RetrySide = Omit<ContactStore, keyof SubmitSide>;

interface State {
  messages: Map<string, string>;
  scores: Map<string, number>;
  failures: Map<string, number>;
  givenUp: Map<string, number>;
}

function requeue({ messages, scores, failures }: State, msgId: string, score: number): boolean {
  const previous = scores.get(msgId);
  if (previous === undefined || !messages.has(msgId)) return false;
  failures.set(msgId, NO_FAILURES);
  scores.set(msgId, Math.max(score, previous + 1));
  return true;
}

function drop({ scores, failures }: State, msgId: string): void {
  scores.delete(msgId);
  failures.delete(msgId);
}

function submitSide(state: State): SubmitSide {
  const { messages, scores, failures, givenUp } = state;
  return {
    saveMessage: async (msgId, payload) => {
      messages.set(msgId, JSON.stringify(payload));
    },
    enqueue: async (msgId, queuedAt) => {
      const score = Date.parse(queuedAt);
      if (!msgId || !Number.isFinite(score)) throw new RangeError(ADMISSION_INPUT_ERROR);
      if (!messages.has(msgId)) throw new Error(ADMISSION_MISSING_ERROR);
      if (requeue(state, msgId, score)) return true;
      if (scores.size >= CONTACT_OUTBOX_MAX) return false;
      failures.set(msgId, NO_FAILURES);
      scores.set(msgId, score);
      return true;
    },
    requeueIfPending: async (msgId, queuedAt) => requeue(state, msgId, Date.parse(queuedAt)),
    discardUnlessPending: async (msgId) => {
      if (scores.has(msgId) && messages.has(msgId)) return CONTACT_DISCARD.pending;
      if (!givenUp.has(msgId)) messages.delete(msgId);
      return CONTACT_DISCARD.discarded;
    },
  };
}

function retrySide(state: State): RetrySide {
  const { messages, scores, failures, givenUp } = state;
  const unchanged = (msgId: string, queuedAt: number) => scores.get(msgId) === queuedAt;
  return {
    getMessage: async (msgId) => {
      const raw = messages.get(msgId);
      return raw === undefined ? null : (JSON.parse(raw) as ContactMessage);
    },
    getPendingIds: async () =>
      [...scores.entries()]
        .sort(([idA, scoreA], [idB, scoreB]) => scoreA - scoreB || (idA < idB ? -1 : 1))
        .map(([msgId]) => msgId),
    getQueuedAt: async (msgId) => scores.get(msgId) ?? null,
    getFailures: async (msgId) => failures.get(msgId) ?? NO_FAILURES,
    recordFailure: async (msgId, queuedAt) => {
      if (!unchanged(msgId, queuedAt)) return false;
      failures.set(msgId, (failures.get(msgId) ?? NO_FAILURES) + FAILURE_INCREMENT);
      return true;
    },
    giveUp: async (msgId, queuedAt) => {
      if (!unchanged(msgId, queuedAt)) return false;
      drop(state, msgId);
      givenUp.set(msgId, Date.now());
      return true;
    },
    dropOrphan: async (msgId, queuedAt) => {
      if (!unchanged(msgId, queuedAt) || messages.has(msgId)) return false;
      drop(state, msgId);
      givenUp.delete(msgId);
      return true;
    },
    removePending: async (msgId) => {
      drop(state, msgId);
      givenUp.delete(msgId);
    },
    countGiveUps: async () => {
      const oldest = Date.now() - CONTACT_MESSAGE_TTL_SECONDS * MS_PER_SECOND;
      for (const [msgId, givenUpAt] of givenUp) {
        if (givenUpAt <= oldest) givenUp.delete(msgId);
      }
      return givenUp.size;
    },
  };
}

export function createFakeContactStore(): FakeContactStore {
  const state: State = {
    messages: new Map(),
    scores: new Map(),
    failures: new Map(),
    givenUp: new Map(),
  };
  return {
    store: { ...submitSide(state), ...retrySide(state) },
    forgetMessage: (msgId) => {
      state.messages.delete(msgId);
    },
  };
}
