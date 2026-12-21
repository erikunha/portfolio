import { vi } from 'vitest';

type Listener = (event: Event) => void;

type Typed = { readonly type: string };

export interface FakeWorkerInstance<Message extends Typed> {
  readonly url: URL | string;
  readonly options?: WorkerOptions | undefined;
  readonly messages: Message[];
  readonly transfers: unknown[][];
  readonly listeners: Map<string, Listener>;
  terminated: boolean;
  postMessage: (message: Message, transfer?: unknown[]) => void;
  addEventListener: (type: string, listener: Listener) => void;
  removeEventListener: (type: string) => void;
  terminate: () => void;
  emit: (type: string, event: Event) => void;
  dispatchEvent: (event: Event) => boolean;
  types: () => string[];
}

export interface FakeWorkerClass<Message extends Typed> {
  new (url: URL | string, options?: WorkerOptions): FakeWorkerInstance<Message>;
  instances: FakeWorkerInstance<Message>[];
  failOnConstruct: boolean;
}

export const WORKER_UNSUPPORTED = 'module workers unsupported';

export function fakeWorkerClass<Message extends Typed>(): FakeWorkerClass<Message> {
  class FakeWorker implements FakeWorkerInstance<Message> {
    static instances: FakeWorkerInstance<Message>[] = [];
    static failOnConstruct = false;
    readonly messages: Message[] = [];
    readonly transfers: unknown[][] = [];
    readonly listeners = new Map<string, Listener>();
    terminated = false;

    constructor(
      readonly url: URL | string,
      readonly options?: WorkerOptions,
    ) {
      if (FakeWorker.failOnConstruct) throw new TypeError(WORKER_UNSUPPORTED);
      FakeWorker.instances.push(this);
    }

    postMessage(message: Message, transfer: unknown[] = []): void {
      this.messages.push(message);
      this.transfers.push(transfer);
    }

    addEventListener(type: string, listener: Listener): void {
      this.listeners.set(type, listener);
    }

    removeEventListener(type: string): void {
      this.listeners.delete(type);
    }

    terminate(): void {
      this.terminated = true;
    }

    emit(type: string, event: Event): void {
      this.listeners.get(type)?.(event);
    }

    dispatchEvent(event: Event): boolean {
      this.emit(event.type, event);
      return true;
    }

    types(): string[] {
      return this.messages.map((message) => message.type);
    }
  }
  return FakeWorker;
}

export function installWorker<Message extends Typed>(): FakeWorkerClass<Message> {
  const FakeWorker = fakeWorkerClass<Message>();
  vi.stubGlobal('Worker', FakeWorker);
  return FakeWorker;
}
