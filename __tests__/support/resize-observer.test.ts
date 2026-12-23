import { afterEach, describe, expect, it, vi } from 'vitest';
import { installResizeObserver } from '@/tests/support/resize-observer';

const element = (name: string): Element => ({ id: name }) as unknown as Element;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the shared ResizeObserver fake', () => {
  it('records each observer and the targets it observes', () => {
    const ro = installResizeObserver();
    const target = element('a');
    const observer = new ResizeObserver(() => undefined);
    observer.observe(target);

    expect(ro.instances).toHaveLength(1);
    expect(ro.latest().observed).toEqual([target]);
  });

  it('stops observing a target after unobserve and everything after disconnect', () => {
    const ro = installResizeObserver();
    const a = element('a');
    const b = element('b');
    const observer = new ResizeObserver(() => undefined);
    observer.observe(a);
    observer.observe(b);
    observer.unobserve(a);
    expect(ro.latest().observed).toEqual([b]);

    observer.disconnect();
    expect(ro.latest().observed).toEqual([]);
    expect(ro.latest().disconnected).toBe(true);
  });

  it('delivers a resize to every live observer of the target, with the observer', () => {
    const ro = installResizeObserver();
    const target = element('a');
    const seen: Array<[number, unknown]> = [];
    const first = new ResizeObserver((entries, observer) => {
      seen.push([entries[0]?.contentRect.width ?? -1, observer]);
    });
    const second = new ResizeObserver(() => seen.push([-2, undefined]));
    first.observe(target);
    second.observe(target);
    second.disconnect();

    ro.resizeAll(target, { width: 320, height: 200 });

    expect(seen).toEqual([[320, first]]);
  });

  it('throws when latest is read before any observer exists', () => {
    const ro = installResizeObserver();
    expect(() => ro.latest()).toThrow('no ResizeObserver was constructed');
  });
});
