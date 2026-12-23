import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const afterMock = vi.hoisted(() => vi.fn());

const registeredTask = (): Promise<void> => {
  const [task] = afterMock.mock.calls[0] as [() => Promise<void>];
  return task();
};

vi.mock('next/server', () => ({ after: afterMock }));

describe('afterResponse', () => {
  let logs: LogSpy;

  beforeEach(() => {
    afterMock.mockReset();
    logs = spyOnLog();
  });

  afterEach(() => {
    logs.restore();
  });

  it('hands the task to after() instead of running it inline', async () => {
    const task = vi.fn(async () => undefined);
    const { afterResponse } = await import('./after-response');

    afterResponse(task);

    expect(afterMock).toHaveBeenCalledOnce();
    expect(task).not.toHaveBeenCalled();
    await registeredTask();
    expect(task).toHaveBeenCalledOnce();
  });

  it('runs the task directly when there is no request scope to attach it to', async () => {
    afterMock.mockImplementation(() => {
      throw new Error('`after` was called outside a request scope');
    });
    const task = vi.fn(async () => undefined);
    const { afterResponse } = await import('./after-response');

    afterResponse(task);

    expect(task).toHaveBeenCalledOnce();
  });

  it('logs a failing task instead of raising it', async () => {
    const { afterResponse } = await import('./after-response');
    afterResponse(async () => {
      throw new Error('boom');
    });

    await registeredTask();
    expect(logs.error).toHaveBeenCalledWith('after-response task failed', expect.anything());
  });
});
