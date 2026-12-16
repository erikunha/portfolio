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
});
