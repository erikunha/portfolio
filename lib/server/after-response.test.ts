import { AfterContext } from 'next/dist/server/after/after-context';
import { workAsyncStorage } from 'next/dist/server/app-render/work-async-storage.external';
import { workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type LogSpy, spyOnLog } from '@/tests/support/log';
import { afterResponse } from './after-response';

await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks');
  Object.assign(globalThis, { AsyncLocalStorage });
});

const REQUEST_CONTEXT = Symbol.for('@next/request-context');
const TASK_FAILED = 'after-response task failed';

function platformContext() {
  const kept: Promise<unknown>[] = [];
  const waitUntil = (promise: Promise<unknown>) => {
    kept.push(promise);
  };
  Object.assign(globalThis, { [REQUEST_CONTEXT]: { get: () => ({ waitUntil }) } });
  return kept;
}

function requestScope() {
  const kept: Promise<unknown>[] = [];
  const onClose: (() => void)[] = [];
  const afterContext = new AfterContext({
    waitUntil: (promise: Promise<unknown>) => {
      kept.push(promise);
    },
    onClose: (callback: () => void) => {
      onClose.push(callback);
    },
    onTaskError: undefined,
  });
  const workStore = { afterContext } as never;
  const run = <T>(callback: () => T): T =>
    workAsyncStorage.run(workStore, () =>
      workUnitAsyncStorage.run({ type: 'request', phase: 'render' } as never, callback),
    );
  const closeResponse = async () => {
    for (const close of onClose) close();
    await Promise.all(kept);
  };
  return { run, closeResponse };
}

describe('afterResponse', () => {
  let logs: LogSpy;

  beforeEach(() => {
    logs = spyOnLog();
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, REQUEST_CONTEXT);
    logs.restore();
  });

  const failing = async () => {
    throw new Error('boom');
  };

  describe('in a request scope', () => {
    it('runs the task only once the response has closed and leaves nothing to wait for', async () => {
      const scope = requestScope();
      const task = vi.fn(async () => undefined);

      const pending = scope.run(() => afterResponse(task));

      expect(pending).toBeUndefined();
      expect(task).not.toHaveBeenCalled();
      await scope.closeResponse();
      expect(task).toHaveBeenCalledOnce();
    });

    it('logs a failing task once instead of raising it', async () => {
      const scope = requestScope();

      scope.run(() => afterResponse(failing));
      await scope.closeResponse();

      expect(logs.error.mock.calls).toEqual([[TASK_FAILED, expect.anything()]]);
    });
  });

  describe('outside a request scope on a platform with waitUntil', () => {
    it('hands the running task to the platform and leaves nothing to wait for', async () => {
      const kept = platformContext();
      let finished = false;
      const { promise: gate, resolve: release } = Promise.withResolvers<void>();

      const pending = afterResponse(async () => {
        await gate;
        finished = true;
      });

      expect(pending).toBeUndefined();
      expect(kept).toHaveLength(1);
      release();
      await kept[0];
      expect(finished).toBe(true);
    });

    it('logs a failing task once and gives the platform a promise that resolves', async () => {
      const kept = platformContext();

      expect(afterResponse(failing)).toBeUndefined();

      expect(kept).toHaveLength(1);
      await expect(kept[0]).resolves.toBeUndefined();
      expect(logs.error.mock.calls).toEqual([[TASK_FAILED, expect.anything()]]);
    });
  });

  describe('with neither', () => {
    it('returns the running task so the caller can wait for it', async () => {
      let finished = false;

      const scheduled = afterResponse(async () => {
        await Promise.resolve();
        finished = true;
      });

      expect(scheduled).toEqual({ unattached: expect.any(Promise) });
      await scheduled?.unattached;
      expect(finished).toBe(true);
    });

    it('logs a failing task once and returns a promise that resolves', async () => {
      await expect(afterResponse(failing)?.unattached).resolves.toBeUndefined();

      expect(logs.error.mock.calls).toEqual([[TASK_FAILED, expect.anything()]]);
    });

    it('logs a task that throws before it returns a promise', async () => {
      const throwing = (): Promise<void> => {
        throw new Error('boom');
      };

      await expect(afterResponse(throwing)?.unattached).resolves.toBeUndefined();

      expect(logs.error.mock.calls).toEqual([[TASK_FAILED, expect.anything()]]);
    });
  });
});
