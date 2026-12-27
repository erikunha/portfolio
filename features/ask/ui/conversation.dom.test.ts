import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_REF_CAP } from '@/lib/rate-limit/forget-limits';

const STORAGE_KEY = 'ask-conversation';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const A = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
const B = '0b9d11e4-7c2a-4f6e-8e0d-2a6b9f3c1d55';
const CONTACT = '5c2e1d0f-3b4a-4c5d-8e6f-7a8b9c0d1e2f';

async function load() {
  vi.resetModules();
  const conversation = await import('./conversation.client');
  const refs = await import('@/lib/state/request-refs.client');
  return { conversation, refs };
}

function forgetAnswers(status: number) {
  const fetchMock = vi.fn(async () => new Response('{}', { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('the per-tab ask conversation', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('writes nothing until the first question, then mints one random uuid and keeps it', async () => {
    const { conversation } = await load();
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    const first = conversation.conversationIdForAsk(null);
    expect(first).toMatch(UUID);
    expect(conversation.conversationIdForAsk(first)).toBe(first);
  });

  it('keeps the earlier conversation erasable after a reload, until a new screen asks', async () => {
    const earlier = (await load()).conversation;
    const before = earlier.conversationIdForAsk(null);
    earlier.recordConversationRequest(before, A);
    const { conversation } = await load();
    expect(conversation.latestConversationRequest()).toBe(A);

    expect(conversation.conversationIdForAsk(null)).not.toBe(before);
    expect(conversation.latestConversationRequest()).toBeNull();
  });

  it('gives a screen that asks again its own conversation back', async () => {
    const { conversation } = await load();
    const first = conversation.conversationIdForAsk(null);
    const second = conversation.conversationIdForAsk(null);

    expect(conversation.conversationIdForAsk(first)).toBe(first);
    expect(second).not.toBe(first);
  });

  it('replaces a tampered stored value with a fresh conversation', async () => {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ id: 'ask:conv:*', questions: -3, requestIds: [42] }),
    );
    const { conversation } = await load();
    expect(conversation.conversationQuestions()).toBe(0);
    expect(conversation.conversationIdForAsk(null)).toMatch(UUID);
  });

  it('counts each logged answer and remembers its request id', async () => {
    const { conversation } = await load();
    const id = conversation.conversationIdForAsk(null) ?? '';
    conversation.recordConversationRequest(id, A);
    conversation.recordConversationRequest(id, B);
    expect(conversation.conversationQuestions()).toBe(2);
    expect(conversation.inConversation(A)).toBe(true);
    expect(conversation.inConversation(CONTACT)).toBe(false);
  });

  it('ignores an answer sent under a conversation that has since ended', async () => {
    const { conversation } = await load();
    const old = conversation.conversationIdForAsk(null) ?? '';
    conversation.endConversation();
    conversation.recordConversationRequest(old, A);
    expect(conversation.conversationQuestions()).toBe(0);
    expect(conversation.inConversation(A)).toBe(false);
  });

  it('forgetting any id of the conversation drops all of its refs and starts a new conversation', async () => {
    const { conversation, refs } = await load();
    const fetchMock = forgetAnswers(200);
    const old = conversation.conversationIdForAsk(null) ?? '';
    for (const id of [A, B]) {
      refs.addRef(id);
      conversation.recordConversationRequest(old, id);
    }
    refs.addRef(CONTACT);

    const outcome = await conversation.forgetWithConversation(A);

    expect(outcome.endedConversation).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(refs.listRefs()).toEqual([CONTACT]);
    expect(conversation.conversationQuestions()).toBe(0);
    const next = conversation.conversationIdForAsk(null);
    expect(next).toMatch(UUID);
    expect(next).not.toBe(old);
  });

  it('keeps the conversation when the forget fails', async () => {
    const { conversation, refs } = await load();
    forgetAnswers(503);
    const id = conversation.conversationIdForAsk(null) ?? '';
    refs.addRef(A);
    conversation.recordConversationRequest(id, A);

    const outcome = await conversation.forgetWithConversation(A);

    expect(outcome.endedConversation).toBe(false);
    expect(conversation.conversationIdForAsk(id)).toBe(id);
    expect(refs.listRefs()).toEqual([A]);
  });

  it('forgetting an id outside the conversation leaves the conversation running', async () => {
    const { conversation, refs } = await load();
    forgetAnswers(200);
    const id = conversation.conversationIdForAsk(null) ?? '';
    conversation.recordConversationRequest(id, A);
    refs.addRef(A);
    refs.addRef(CONTACT);

    const outcome = await conversation.forgetWithConversation(CONTACT);

    expect(outcome.endedConversation).toBe(false);
    expect(conversation.conversationIdForAsk(id)).toBe(id);
    expect(refs.listRefs()).toEqual([A]);
  });

  it('keeps working in memory when session storage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const { conversation } = await load();
    const id = conversation.conversationIdForAsk(null) ?? '';
    expect(id).toMatch(UUID);
    conversation.recordConversationRequest(id, A);
    expect(conversation.conversationQuestions()).toBe(1);
  });
});

describe('the stored conversation', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const stored = (value: Record<string, unknown>) =>
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ id: A, questions: 2, requestIds: [B], ...value }),
    );
  const storedValue = () => JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? 'null');

  it('is restored when every field is well formed', async () => {
    stored({ questions: 0 });
    const { conversation } = await load();
    expect(conversation.conversationIdForAsk(A)).toBe(A);
    expect(conversation.latestConversationRequest()).toBe(B);
  });

  it.each([
    ['an id that is not a uuid', { id: 'ask:conv:*' }],
    ['an id with text before the uuid', { id: `x${A}` }],
    ['an id with text after the uuid', { id: `${A}x` }],
    ['an id that only prints like a uuid', { id: [A] }],
    ['a negative question count', { questions: -1 }],
    ['a fractional question count', { questions: 1.5 }],
    ['a question count that is text', { questions: '2' }],
    ['a request id that is not a ref', { requestIds: [42] }],
  ])('is discarded whole for %s', async (_, broken) => {
    stored(broken);
    const { conversation } = await load();
    expect(conversation.conversationQuestions()).toBe(0);
    expect(conversation.latestConversationRequest()).toBeNull();
    expect(conversation.conversationIdForAsk(null)).not.toBe(A);
  });

  it('keeps only the newest request ids up to the cap', async () => {
    const ids = Array.from({ length: SESSION_REF_CAP + 1 }, (_, index) => `ref-${index}`);
    stored({ requestIds: ids });
    const { conversation } = await load();
    expect(conversation.inConversation('ref-0')).toBe(false);
    expect(conversation.inConversation('ref-1')).toBe(true);
    conversation.recordConversationRequest(A, 'newest');
    expect(storedValue().requestIds).toEqual([...ids.slice(2), 'newest']);
  });

  it('starts with no request ids and lists a repeated one once, newest last', async () => {
    const { conversation } = await load();
    const id = conversation.conversationIdForAsk(null);
    expect(storedValue()).toEqual({ id, questions: 0, requestIds: [] });
    for (const request of [A, B, A]) conversation.recordConversationRequest(id, request);
    expect(storedValue()).toEqual({ id, questions: 3, requestIds: [B, A] });
  });

  it('records nothing sent under another conversation id', async () => {
    const { conversation } = await load();
    conversation.conversationIdForAsk(null);
    conversation.recordConversationRequest(CONTACT, A);
    expect(conversation.conversationQuestions()).toBe(0);
  });

  it('is removed from the tab when the conversation ends, and ending none does nothing', async () => {
    const { conversation } = await load();
    expect(() => conversation.endConversation()).not.toThrow();
    conversation.conversationIdForAsk(null);
    conversation.endConversation();
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('counts no questions on the server', async () => {
    stored({});
    const { conversation } = await load();
    const Count = () => createElement('p', null, conversation.useConversationQuestions());
    expect(renderToString(createElement(Count))).toBe('<p>0</p>');
  });
});

describe('the conversation id outside a secure context', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('still mints a random v4 uuid when crypto.randomUUID is missing, so the questions stay linked', async () => {
    vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      throw new TypeError('crypto.randomUUID is not a function');
    });
    const { conversation } = await load();
    const id = conversation.conversationIdForAsk(null) ?? '';
    expect(id).toMatch(UUID);
    conversation.recordConversationRequest(id, A);
    conversation.recordConversationRequest(id, B);
    expect(conversation.conversationQuestions()).toBe(2);
  });
});

describe('the conversation id source', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('builds the id from crypto.getRandomValues even when randomUUID exists', async () => {
    const randomUUID = vi.fn(() => 'not-the-source');
    vi.stubGlobal('crypto', {
      randomUUID,
      getRandomValues: (bytes: Uint8Array) => {
        bytes.forEach((_, index) => {
          bytes[index] = index;
        });
        return bytes;
      },
    });
    const { conversation } = await load();
    expect(conversation.conversationIdForAsk(null)).toBe('00010203-0405-4607-8809-0a0b0c0d0e0f');
    expect(randomUUID).not.toHaveBeenCalled();
  });

  it('mints a lower-case v4 uuid when randomUUID is undefined', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    const { conversation } = await load();
    expect(conversation.conversationIdForAsk(null)).toMatch(UUID);
  });

  it('shares the request ref length limit with the ref store', async () => {
    const { conversation, refs } = await load();
    const id = conversation.conversationIdForAsk(null) ?? '';
    const longest = 'r'.repeat(128);
    const tooLong = 'r'.repeat(129);
    refs.addRef(tooLong);
    conversation.recordConversationRequest(id, tooLong);
    expect(refs.listRefs()).toEqual([]);
    expect(conversation.conversationQuestions()).toBe(0);
    refs.addRef(longest);
    conversation.recordConversationRequest(id, longest);
    expect(refs.listRefs()).toEqual([longest]);
    expect(conversation.inConversation(longest)).toBe(true);
  });
});
