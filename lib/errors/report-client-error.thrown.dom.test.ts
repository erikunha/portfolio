import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportClientError } from '@/lib/errors/report-client-error.client';
import { MAX_MESSAGE_LENGTH, MAX_STACK_LENGTH } from '@/lib/errors/report-limits';

const BRIDGE_STATE_KEY = Symbol.for('erikunha.dev/error-bridge');
const COMPONENT_STACK = '\n    at Island';
const LONG_MESSAGE = 'm'.repeat(MAX_MESSAGE_LENGTH + 1);
const LONG_STACK = 's'.repeat(MAX_STACK_LENGTH + 1);

const fetchSpy = vi.fn(
  async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }),
);
const sent = () =>
  JSON.parse(String(fetchSpy.mock.calls[0]?.[1].body)) as { message: string; stack?: string };

describe('reportClientError with a thrown value the server could refuse', () => {
  beforeEach(() => {
    Reflect.deleteProperty(window, BRIDGE_STATE_KEY);
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => {
    fetchSpy.mockClear();
    vi.unstubAllGlobals();
  });

  it.each([null, undefined, 'thrown text', 42])('reports %s as its text', (thrown) => {
    reportClientError('[test]', thrown);
    expect(sent().message).toBe(`[test] ${String(thrown)}`);
  });

  it('sends no stack for a primitive thrown without a component stack', () => {
    reportClientError('[test]', 'thrown text');
    expect(sent().stack).toBeUndefined();
  });

  it('sends the component stack alone for a primitive', () => {
    reportClientError('[test]', 'thrown text', COMPONENT_STACK);
    expect(sent().stack).toBe(COMPONENT_STACK);
  });

  it('names the type of an object without a message and drops a stack that is not text', () => {
    reportClientError('[test]', { token: 'value', stack: 7 });
    expect(sent().message).toBe('[test] [object Object]');
    expect(sent().stack).toBeUndefined();
  });

  it('shortens a long message and stack to what the server accepts', () => {
    reportClientError('[test]', Object.assign(new Error(LONG_MESSAGE), { stack: LONG_STACK }));
    expect(sent().message).toHaveLength(MAX_MESSAGE_LENGTH);
    expect(sent().stack).toHaveLength(MAX_STACK_LENGTH);
  });

  it('shortens a long window error the bridge picks up', () => {
    window.dispatchEvent(new ErrorEvent('error', { message: LONG_MESSAGE }));
    expect(sent().message).toHaveLength(MAX_MESSAGE_LENGTH);
  });

  it('reports a rejected error whose message and stack are not text', () => {
    const reason = Object.assign(new Error(), { message: Symbol('s'), stack: 7 });
    const event = Object.assign(new Event('unhandledrejection'), { reason });
    window.dispatchEvent(event);
    expect(sent().message).toBe('unhandled promise rejection');
    expect(sent().stack).toBeUndefined();
  });
});
