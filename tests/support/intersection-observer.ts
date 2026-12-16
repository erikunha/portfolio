import { vi } from 'vitest';

export type IntersectionChange = Partial<IntersectionObserverEntry> & {
  target: Element;
  isIntersecting: boolean;
};

export type IntersectionCallback = (
  entries: IntersectionChange[],
  observer?: FakeIntersectionObserver,
) => void;

export class FakeIntersectionObserver {
  readonly root = null;
  readonly rootMargin: string;
  readonly thresholds: readonly number[];
  observed: Element[] = [];
  disconnected = false;

  constructor(
    readonly callback: IntersectionCallback,
    readonly options?: IntersectionObserverInit,
    registry: FakeIntersectionObserver[] = [],
  ) {
    this.rootMargin = options?.rootMargin ?? '0px';
    const threshold = options?.threshold ?? 0;
    this.thresholds = Array.isArray(threshold) ? threshold : [threshold];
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

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  intersect(changes: IntersectionChange[]): void {
    this.callback(changes, this);
  }
}

export interface IntersectionObserverStub {
  readonly instances: FakeIntersectionObserver[];
  latest: () => FakeIntersectionObserver;
  intersectAll: (target: Element, isIntersecting: boolean) => void;
}

export function installIntersectionObserver(): IntersectionObserverStub {
  const instances: FakeIntersectionObserver[] = [];
  class RegisteredObserver extends FakeIntersectionObserver {
    constructor(callback: IntersectionCallback, options?: IntersectionObserverInit) {
      super(callback, options, instances);
    }
  }
  vi.stubGlobal('IntersectionObserver', RegisteredObserver);
  return {
    instances,
    latest: () => {
      const last = instances.at(-1);
      if (last === undefined) throw new Error('no IntersectionObserver was constructed');
      return last;
    },
    intersectAll: (target, isIntersecting) => {
      for (const observer of instances) {
        if (!observer.disconnected && observer.observed.includes(target)) {
          observer.intersect([{ target, isIntersecting }]);
        }
      }
    },
  };
}
