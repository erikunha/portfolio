import { afterEach, describe, expect, it, vi } from 'vitest';
import { lens } from '@/features/home/github/engine/camera';
import { overlay } from './overlay';

const sized = (width: number) => {
  document.body.innerHTML =
    '<div class="github-city"><div data-city-head></div><div id="surface"></div>' +
    '<div id="host"></div></div>';
  const section = document.body.firstElementChild as HTMLElement;
  Object.defineProperty(section, 'clientWidth', { value: width });
  const host = document.getElementById('host') as HTMLElement;
  const surface = document.getElementById('surface') as HTMLElement;
  const totals = document.createElement('div');
  totals.setAttribute('data-city-copy', '');
  section.append(totals);
  return {
    host,
    surface,
    totals,
    made: overlay({ host, surface, locale: 'pt', still: () => false }),
  };
};
const found = lens(1000, 500, false);

afterEach(() => {
  document.body.replaceChildren();
});

describe('interactive layer wiring', () => {
  it('puts no control on the page before there is a picture to move', () => {
    const { host, surface } = sized(1100);
    expect(host.childElementCount).toBe(0);
    expect(surface.hasAttribute('tabindex')).toBe(false);
  });

  it('frames the city left of the panel when wide, and high up when narrow', () => {
    const wide = sized(1100).made.lens?.(found, 1000, 500);
    expect([wide?.centreX, wide?.centreY]).toEqual([460, 230]);
    const narrow = sized(350).made.lens?.(found, 1000, 500);
    expect([narrow?.centreX, narrow?.centreY]).toEqual([found.centreX, 170]);
  });

  it('reserves the space above tall totals when a card cannot fit beside them', () => {
    const { surface, totals, made } = sized(291);
    surface.append(document.createElement('canvas'));
    vi.spyOn(totals, 'getBoundingClientRect').mockReturnValue(new DOMRect(44, 600, 291, 808));
    expect(made.room?.(390, 1408)).toEqual({ left: 0, top: 0, right: 390, bottom: 600 });
  });

  it('charges a card nothing before any name is placed', () => {
    const { made } = sized(1100);
    expect(made.clash?.({ left: 0, top: 0, right: 10, bottom: 10 })).toBe(0);
  });
});
