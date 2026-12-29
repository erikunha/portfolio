import { vi } from 'vitest';

export type IntersectionChange = Partial<IntersectionObserverEntry> & {
  target: Element;
  isIntersecting: boolean;
};

export type IntersectionCallback = (
  entries: IntersectionChange[],
  observer?: FakeIntersectionObserver,
) => void;

export interface IntersectionObserverDefaults {
  root?: Element | Document | null;
  rootMargin?: string;
}

export class FakeIntersectionObserver {
  readonly root: Element | Document | null;
  readonly rootMargin: string;
  readonly thresholds: readonly number[];
  observed: Element[] = [];
  disconnected = false;
  private pending: IntersectionChange[] = [];

  constructor(
    readonly callback: IntersectionCallback,
    readonly options?: IntersectionObserverInit,
    registry: FakeIntersectionObserver[] = [],
    defaults: IntersectionObserverDefaults = {},
  ) {
    this.root = options?.root ?? defaults.root ?? null;
    this.rootMargin = options?.rootMargin ?? defaults.rootMargin ?? '0px';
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

  queue(changes: IntersectionChange[]): void {
    this.pending.push(...changes);
  }

  takeRecords(): IntersectionObserverEntry[] {
    return this.pending.splice(0) as IntersectionObserverEntry[];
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

export interface InstallIntersectionObserverOptions extends IntersectionObserverDefaults {
  supported?: boolean;
}

export function installIntersectionObserver(
  options: InstallIntersectionObserverOptions = {},
): IntersectionObserverStub {
  const { supported = true, ...defaults } = options;
  const instances: FakeIntersectionObserver[] = [];
  class RegisteredObserver extends FakeIntersectionObserver {
    constructor(callback: IntersectionCallback, observerOptions?: IntersectionObserverInit) {
      super(callback, observerOptions, instances, defaults);
    }
  }
  vi.stubGlobal('IntersectionObserver', supported ? RegisteredObserver : undefined);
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
          const intersectionRatio = Number(isIntersecting);
          const intersectionRect = { height: 0 } as DOMRectReadOnly;
          observer.intersect([{ target, isIntersecting, intersectionRatio, intersectionRect }]);
        }
      }
    },
  };
}
