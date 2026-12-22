import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACKOFF_BASE_MS,
  buildLogPayload,
  type LogPayload,
  MAX_DEDUP_SIZE,
  postLog,
} from '@/lib/errors/error-bridge.client';

type RecordedPost = { message: string };

function createFetchRecorder() {
  const posts: RecordedPost[] = [];
  const spy = vi.fn(async (_url: string, opts: RequestInit) => {
    posts.push(JSON.parse(opts.body as string) as RecordedPost);
    return new Response(null, { status: 204 });
  });
  return { posts, spy };
}

async function waitForPost(posts: RecordedPost[], message: string): Promise<void> {
  await vi.waitFor(() => {
    expect(posts.some((post) => post.message === message)).toBe(true);
  });
}

function fireErrorWithInstance(message: string, err: Error): void {
  const event = Object.assign(new Event('error'), {
    message,
    error: err,
  }) as ErrorEvent;
  window.dispatchEvent(event);
}

describe('buildLogPayload', () => {
  it('returns level="error", message, and an ISO ts string', () => {
    const payload: LogPayload = buildLogPayload('boom', undefined);
    expect(payload.level).toBe('error');
    expect(payload.message).toBe('boom');
    expect(typeof payload.ts).toBe('string');
    expect(new Date(payload.ts).getTime()).not.toBeNaN();
  });

  it('includes stack when provided', () => {
    const payload = buildLogPayload('err', 'at foo (bar:1:1)');
    expect(payload.stack).toBe('at foo (bar:1:1)');
  });

  it('omits stack when not provided', () => {
    const payload = buildLogPayload('err', undefined);
    expect('stack' in payload).toBe(false);
  });

  it('includes the url from window and leaves the user agent to the server', () => {
    const payload = buildLogPayload('err', undefined);
    expect(typeof payload.url).toBe('string');
    expect('userAgent' in payload).toBe(false);
  });
});

describe('buildLogPayload page url', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('sends the origin and path only, never the query string or fragment', () => {
    window.history.replaceState(null, '', '/cv?fbclid=abc123&email=visitor%40example.com#section');
    const payload = buildLogPayload('err', undefined);
    expect(payload.url).toBe(`${window.location.origin}/cv`);
  });
});

describe('MAX_DEDUP_SIZE', () => {
  it('is exported and is a positive integer (FIFO eviction cap)', () => {
    expect(typeof MAX_DEDUP_SIZE).toBe('number');
    expect(MAX_DEDUP_SIZE).toBeGreaterThan(0);
    expect(Number.isInteger(MAX_DEDUP_SIZE)).toBe(true);
  });
});

describe('dedup: window error event behavior', () => {
  let recorder: ReturnType<typeof createFetchRecorder>;

  beforeEach(() => {
    recorder = createFetchRecorder();
    vi.stubGlobal('fetch', recorder.spy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('posts the first error event', async () => {
    const err = new Error('bridge-unique-1');
    fireErrorWithInstance('bridge-unique-1', err);
    await waitForPost(recorder.posts, 'bridge-unique-1');
    expect(recorder.posts.filter((post) => post.message === 'bridge-unique-1')).toHaveLength(1);
  });

  it('deduplicates the same error fired twice within 100ms', async () => {
    const err = new Error('bridge-dup-1');
    fireErrorWithInstance('bridge-dup-1', err);
    fireErrorWithInstance('bridge-dup-1', err);
    await waitForPost(recorder.posts, 'bridge-dup-1');
    expect(recorder.posts.filter((post) => post.message === 'bridge-dup-1')).toHaveLength(1);
  });

  it('allows the same error to be re-emitted after the 100ms dedup window elapses', async () => {
    vi.useFakeTimers();
    const err = new Error('bridge-refire-1');
    fireErrorWithInstance('bridge-refire-1', err);
    vi.advanceTimersByTime(150);
    fireErrorWithInstance('bridge-refire-1', err);
    await vi.runAllTimersAsync();
    expect(recorder.posts.filter((post) => post.message === 'bridge-refire-1')).toHaveLength(2);
  });
});

describe('dedup: FIFO eviction at MAX_DEDUP_SIZE', () => {
  let recorder: ReturnType<typeof createFetchRecorder>;

  beforeEach(() => {
    recorder = createFetchRecorder();
    vi.stubGlobal('fetch', recorder.spy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('evicts the oldest entry when the map is full, allowing that key to be re-emitted', async () => {
    vi.useFakeTimers();

    const prefix = 'fifo-evict-';

    const evictedMsg = `${prefix}0`;
    const firstError = new Error(evictedMsg);

    for (let i = 0; i < MAX_DEDUP_SIZE; i++) {
      const msg = `${prefix}${i}`;
      fireErrorWithInstance(msg, i === 0 ? firstError : new Error(msg));
    }

    fireErrorWithInstance(`${prefix}trigger`, new Error(`${prefix}trigger`));

    fireErrorWithInstance(evictedMsg, firstError);

    await vi.runAllTimersAsync();

    expect(recorder.posts.filter((post) => post.message === evictedMsg)).toHaveLength(2);
    expect(recorder.posts.filter((post) => post.message === `${prefix}trigger`)).toHaveLength(1);
  });
});

describe('dedup: repeated module instantiation in the same window', () => {
  let recorder: ReturnType<typeof createFetchRecorder>;

  beforeEach(() => {
    recorder = createFetchRecorder();
    vi.stubGlobal('fetch', recorder.spy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('posts the error once when the bridge module is instantiated a second time', async () => {
    vi.resetModules();
    await import('@/lib/errors/error-bridge.client');

    const err = new Error('bridge-reimport-1');
    fireErrorWithInstance('bridge-reimport-1', err);
    await waitForPost(recorder.posts, 'bridge-reimport-1');
    expect(recorder.posts.filter((post) => post.message === 'bridge-reimport-1')).toHaveLength(1);
  });

  it('keeps deduplicating a replayed error after the bridge module is instantiated again', async () => {
    vi.resetModules();
    await import('@/lib/errors/error-bridge.client');

    const err = new Error('bridge-reimport-dup-1');
    fireErrorWithInstance('bridge-reimport-dup-1', err);
    fireErrorWithInstance('bridge-reimport-dup-1', err);
    await waitForPost(recorder.posts, 'bridge-reimport-dup-1');
    expect(recorder.posts.filter((post) => post.message === 'bridge-reimport-dup-1')).toHaveLength(
      1,
    );
  });
});

describe('report delivery and its exact time limits', () => {
  const BRIDGE_STATE_KEY = Symbol.for('erikunha.dev/error-bridge');
  const DEDUP_WINDOW_MS = 100;
  const fetchSpy = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));

  beforeEach(() => {
    const state = (window as unknown as Record<symbol, object>)[BRIDGE_STATE_KEY] as object;
    Object.assign(state, { failures: 0, blockedUntil: 0, reported: 0 });
    fetchSpy.mockClear();
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const sent = () =>
    fetchSpy.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as LogPayload);

  it('posts JSON to the log route in a request that outlives the page', () => {
    postLog(buildLogPayload('delivery-shape', undefined));
    expect(fetchSpy).toHaveBeenCalledExactlyOnceWith('/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: expect.stringContaining('delivery-shape'),
      keepalive: true,
    });
  });

  it('reports the same error again once the dedup window has passed in full', () => {
    const err = new Error('edge-dedup');
    fireErrorWithInstance('edge-dedup', err);
    vi.advanceTimersByTime(DEDUP_WINDOW_MS - 1);
    fireErrorWithInstance('edge-dedup', err);
    expect(sent()).toHaveLength(1);

    vi.advanceTimersByTime(1);
    fireErrorWithInstance('edge-dedup', err);
    expect(sent()).toHaveLength(2);
  });

  it('keeps two errors apart when only their stacks differ', () => {
    for (const stack of ['at first', 'at second']) {
      fireErrorWithInstance('same-message', Object.assign(new Error('same-message'), { stack }));
    }
    expect(sent().map((post) => post.stack)).toEqual(['at first', 'at second']);
  });

  it('sends again at the very millisecond the backoff ends', async () => {
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 500 }));
    postLog(buildLogPayload('refused', undefined));
    await vi.advanceTimersByTimeAsync(BACKOFF_BASE_MS - 1);
    postLog(buildLogPayload('too-early', undefined));
    await vi.advanceTimersByTimeAsync(1);
    postLog(buildLogPayload('on-time', undefined));
    expect(sent().map((post) => post.message)).toEqual(['refused', 'on-time']);
  });
});
