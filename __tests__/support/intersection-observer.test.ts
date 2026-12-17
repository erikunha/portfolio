import { afterEach, describe, expect, it, vi } from 'vitest';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';

const element = (name: string): Element => ({ id: name }) as unknown as Element;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the shared IntersectionObserver fake', () => {
  it('records each observer with its options and the targets it observes', () => {
    const io = installIntersectionObserver();
    const target = element('a');
    const observer = new IntersectionObserver(() => undefined, {
      rootMargin: '10px',
      threshold: [0, 1],
    });
    observer.observe(target);

    expect(io.instances).toHaveLength(1);
    expect(io.latest().options).toEqual({ rootMargin: '10px', threshold: [0, 1] });
    expect(io.latest().observed).toEqual([target]);
    expect(observer.rootMargin).toBe('10px');
    expect(observer.thresholds).toEqual([0, 1]);
  });

  it('delivers an intersection to every live observer of the target, with the observer', () => {
    const io = installIntersectionObserver();
    const target = element('a');
    const seen: Array<[boolean, unknown]> = [];
    const watching = new IntersectionObserver((entries, observer) => {
      for (const entry of entries) seen.push([entry.isIntersecting, observer]);
    });
    const gone = new IntersectionObserver(() => seen.push([false, 'disconnected']));
    watching.observe(target);
    gone.observe(target);
    gone.disconnect();

    io.intersectAll(target, true);

    expect(seen).toEqual([[true, watching]]);
  });

  it('stops delivering to a target once it is unobserved', () => {
    const io = installIntersectionObserver();
    const target = element('a');
    const callback = vi.fn();
    const observer = new IntersectionObserver(callback);
    observer.observe(target);
    observer.unobserve(target);

    io.intersectAll(target, true);

    expect(callback).not.toHaveBeenCalled();
    expect(io.latest().observed).toEqual([]);
  });

  it('refuses to name the latest observer when none was built', () => {
    const io = installIntersectionObserver();
    expect(() => io.latest()).toThrow(/no IntersectionObserver/);
  });

  it('hands every observer the root option, from the constructor or the install default', () => {
    const rootElement = element('root');
    installIntersectionObserver({ root: rootElement });
    const own = element('own');

    expect(new IntersectionObserver(() => undefined).root).toBe(rootElement);
    expect(new IntersectionObserver(() => undefined, { root: own }).root).toBe(own);
  });

  it('has no root unless one is given', () => {
    installIntersectionObserver();
    expect(new IntersectionObserver(() => undefined).root).toBeNull();
  });

  it('applies the install rootMargin unless the constructor sets one', () => {
    installIntersectionObserver({ rootMargin: '20px' });

    expect(new IntersectionObserver(() => undefined).rootMargin).toBe('20px');
    expect(new IntersectionObserver(() => undefined, { rootMargin: '5px' }).rootMargin).toBe('5px');
  });

  it('returns the queued records once from takeRecords, then an empty list', () => {
    const io = installIntersectionObserver();
    const observer = new IntersectionObserver(() => undefined);
    const target = element('a');
    expect(observer.takeRecords()).toEqual([]);

    io.latest().queue([{ target, isIntersecting: true }]);

    expect(observer.takeRecords()).toEqual([{ target, isIntersecting: true }]);
    expect(observer.takeRecords()).toEqual([]);
  });

  it('delivers to observers in the order they were built', () => {
    const io = installIntersectionObserver();
    const target = element('a');
    const order: string[] = [];
    for (const name of ['first', 'second', 'third']) {
      new IntersectionObserver(() => order.push(name)).observe(target);
    }

    io.intersectAll(target, true);

    expect(order).toEqual(['first', 'second', 'third']);
  });

  it('can stand for a browser without the API', () => {
    const io = installIntersectionObserver({ supported: false });

    expect(typeof IntersectionObserver).toBe('undefined');
    expect(io.instances).toEqual([]);
  });
});
