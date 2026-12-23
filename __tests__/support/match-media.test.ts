import { afterEach, describe, expect, it, vi } from 'vitest';
import { installMatchMedia } from '@/tests/support/match-media';

const QUERY = '(prefers-reduced-motion: reduce)';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the shared matchMedia fake', () => {
  it('answers each query from the initial value and records what was asked', () => {
    const media = installMatchMedia({ [QUERY]: true });

    expect(matchMedia(QUERY).matches).toBe(true);
    expect(matchMedia('(min-width: 1px)').matches).toBe(false);
    expect(media.queries()).toEqual([QUERY, '(min-width: 1px)']);
  });

  it('tells change listeners the new state and counts them until they leave', () => {
    const media = installMatchMedia(false);
    const list = matchMedia(QUERY);
    const seen: boolean[] = [];
    const listener = (event: MediaQueryListEvent) => seen.push(event.matches);
    list.addEventListener('change', listener);

    media.emit(QUERY, true);
    expect(seen).toEqual([true]);
    expect(list.matches).toBe(true);
    expect(media.listenerCount(QUERY)).toBe(1);

    list.removeEventListener('change', listener);
    media.emit(QUERY, false);
    expect(seen).toEqual([true]);
    expect(media.listenerCount(QUERY)).toBe(0);
  });

  it('reaches listeners added through the legacy addListener', () => {
    const media = installMatchMedia(false);
    const list = matchMedia(QUERY);
    const seen: string[] = [];
    list.addListener((event) => seen.push(event.media));

    media.emit(QUERY, true);

    expect(seen).toEqual([QUERY]);
  });

  it('calls the onchange handler of every list for the query when it changes', () => {
    const media = installMatchMedia(false);
    const first = matchMedia(QUERY);
    const second = matchMedia(QUERY);
    const seen: Array<[string, boolean]> = [];
    first.onchange = (event) => seen.push(['first', event.matches]);
    second.onchange = (event) => seen.push(['second', event.matches]);

    media.emit(QUERY, true);

    expect(seen).toEqual([
      ['first', true],
      ['second', true],
    ]);
  });
});
