import type { Page } from '@playwright/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRAME_DEADLINE_MS, settleFrames } from '@/tests/e2e/_helpers/geometry';

const inNode = {
  evaluate: (run: (arg: unknown) => unknown, arg: unknown) => Promise.resolve(run(arg)),
} as unknown as Page;

function outcomeOf(wait: Promise<void>): () => string {
  let outcome = 'still pending';
  wait.then(
    () => {
      outcome = 'resolved';
    },
    (error: Error) => {
      outcome = error.message;
    },
  );
  return () => outcome;
}

describe('settleFrames', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('rejects with the name of the wait when no frame is ever produced', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const outcome = outcomeOf(settleFrames(inNode, 2, 'the drawer paint'));

    await vi.advanceTimersByTimeAsync(FRAME_DEADLINE_MS);

    expect(outcome()).toBe(
      `the drawer paint: 2 animation frame(s) did not arrive within ${FRAME_DEADLINE_MS}ms`,
    );
  });

  it('resolves once the requested frames arrive, leaving no deadline behind', async () => {
    let frames = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
      frames += 1;
      queueMicrotask(callback);
      return frames;
    });

    await settleFrames(inNode, 3);

    expect(frames).toBe(3);
    expect(vi.getTimerCount()).toBe(0);
  });
});
