import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeWorkerClass, installWorker, WORKER_UNSUPPORTED } from '@/tests/support/worker';

type Message = { type: 'start' | 'stop' };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the shared Worker fake', () => {
  it('installs independent worker registries and restores the original global', () => {
    const original = globalThis.Worker;
    const First = installWorker<Message>();
    const worker = new Worker('/first.js');
    First.failOnConstruct = true;

    const Second = installWorker<Message>();
    const secondWorker = new Worker('/second.js');
    expect(First.instances).toEqual([worker]);
    expect(Second.instances).toEqual([secondWorker]);
    expect(First.failOnConstruct).toBe(true);
    expect(Second.failOnConstruct).toBe(false);

    vi.unstubAllGlobals();
    expect(globalThis.Worker).toBe(original);
  });

  it('records each worker with its url, options, messages and transfers', () => {
    const FakeWorker = fakeWorkerClass<Message>();
    const worker = new FakeWorker('/rain.js', { type: 'module' });
    const buffer = new ArrayBuffer(1);
    worker.postMessage({ type: 'start' }, [buffer]);
    worker.postMessage({ type: 'stop' });

    expect(FakeWorker.instances).toEqual([worker]);
    expect(worker.url).toBe('/rain.js');
    expect(worker.options).toEqual({ type: 'module' });
    expect(worker.messages).toEqual([{ type: 'start' }, { type: 'stop' }]);
    expect(worker.transfers).toEqual([[buffer], []]);
    expect(worker.types()).toEqual(['start', 'stop']);
  });

  it('delivers an emitted event to the listener of its type until it is removed', () => {
    const FakeWorker = fakeWorkerClass<Message>();
    const worker = new FakeWorker('/rain.js');
    const received: string[] = [];
    worker.addEventListener('message', (event) => received.push(event.type));
    worker.emit('message', new Event('message'));
    worker.removeEventListener('message');
    worker.emit('message', new Event('message'));

    expect(received).toEqual(['message']);
  });

  it('reports termination', () => {
    const FakeWorker = fakeWorkerClass<Message>();
    const worker = new FakeWorker('/rain.js');
    worker.terminate();
    expect(worker.terminated).toBe(true);
  });

  it('throws on construction when the browser cannot start module workers', () => {
    const FakeWorker = fakeWorkerClass<Message>();
    FakeWorker.failOnConstruct = true;
    expect(() => new FakeWorker('/rain.js')).toThrow(WORKER_UNSUPPORTED);
    expect(FakeWorker.instances).toEqual([]);
  });

  it('keeps one registry per class, so two test files never share workers', () => {
    const First = fakeWorkerClass<Message>();
    const Second = fakeWorkerClass<Message>();
    const worker = new First('/rain.js');
    expect(First.instances).toEqual([worker]);
    expect(Second.instances).toEqual([]);
  });

  it('delivers a dispatched event to the listener of its type', () => {
    const FakeWorker = fakeWorkerClass<Message>();
    const worker = new FakeWorker('/rain.js');
    const received: Event[] = [];
    worker.addEventListener('error', (event) => received.push(event));
    const failure = new Event('error');

    expect(worker.dispatchEvent(failure)).toBe(true);
    worker.dispatchEvent(new Event('message'));

    expect(received).toEqual([failure]);
  });
});
