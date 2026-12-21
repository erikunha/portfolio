import { describe, expect, it, vi } from 'vitest';
import { settleTestBodies, trackTestBody } from './settled-it';

describe('settleTestBodies', () => {
  it('waits for a tracked body that is still running', async () => {
    const body = Promise.withResolvers<void>();
    const finished = vi.fn();
    const running = trackTestBody(() => body.promise)();
    const drained = settleTestBodies().then(finished);
    await Promise.resolve();
    expect(finished).not.toHaveBeenCalled();
    body.resolve();
    await Promise.all([running, drained]);
    expect(finished).toHaveBeenCalledOnce();
  });

  it('settles when a tracked body rejects, without rethrowing', async () => {
    const body = Promise.withResolvers<void>();
    const failing = trackTestBody(() => body.promise)();
    const drained = settleTestBodies();
    body.reject(new Error('body failed'));
    await expect(failing).rejects.toThrow('body failed');
    await expect(drained).resolves.toBeUndefined();
  });

  it('forgets a body once it settles', async () => {
    const done = trackTestBody(() => Promise.resolve('done'))();
    await done;
    const next = vi.spyOn(done, 'then');
    await settleTestBodies();
    expect(next).not.toHaveBeenCalled();
    next.mockRestore();
  });
});
