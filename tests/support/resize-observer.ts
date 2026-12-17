import { vi } from 'vitest';

export interface ResizeSize {
  width: number;
  height: number;
}

export type ResizeChange = Partial<ResizeObserverEntry> & {
  target: Element;
  contentRect: DOMRectReadOnly;
};

export type ResizeCallback = (entries: ResizeChange[], observer: FakeResizeObserver) => void;

export class FakeResizeObserver {
  observed: Element[] = [];
  disconnected = false;

  constructor(
    readonly callback: ResizeCallback,
    registry: FakeResizeObserver[] = [],
  ) {
    registry.push(this);
  }

  observe(target: Element): void {
    this.observed.push(target);
  }

  unobserve(target: Element): void {
    this.observed = this.observed.filter((element) => element !== target);
  }

  disconnect(): void {
    this.disconnected = true;
    this.observed = [];
  }

  resize(changes: ResizeChange[]): void {
    this.callback(changes, this);
  }
}

export interface ResizeObserverStub {
  readonly instances: FakeResizeObserver[];
  latest: () => FakeResizeObserver;
  resizeAll: (target: Element, size: ResizeSize) => void;
}

export function installResizeObserver(): ResizeObserverStub {
  const instances: FakeResizeObserver[] = [];
  class RegisteredObserver extends FakeResizeObserver {
    constructor(callback: ResizeCallback) {
      super(callback, instances);
    }
  }
  vi.stubGlobal('ResizeObserver', RegisteredObserver);
  return {
    instances,
    latest: () => {
      const last = instances.at(-1);
      if (last === undefined) throw new Error('no ResizeObserver was constructed');
      return last;
    },
    resizeAll: (target, { width, height }) => {
      const contentRect = { width, height } as DOMRectReadOnly;
      for (const observer of instances) {
        if (!observer.disconnected && observer.observed.includes(target)) {
          observer.resize([{ target, contentRect }]);
        }
      }
    },
  };
}
