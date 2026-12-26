import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportClientError } from '@/lib/errors/report-client-error.client';

const BRIDGE_STATE_KEY = Symbol.for('erikunha.dev/error-bridge');
const COMPONENT_STACK = '\n    at Island';

const fetchSpy = vi.fn(
  async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }),
);
const sent = () =>
  JSON.parse(String(fetchSpy.mock.calls[0]?.[1].body)) as { message: string; stack?: string };

describe('reportClientError with a thrown value that is not an object', () => {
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

  it('keeps the component stack the caller knows', () => {
    reportClientError('[test]', 'thrown text', COMPONENT_STACK);
    expect(sent().stack).toBe(COMPONENT_STACK);
  });
});
