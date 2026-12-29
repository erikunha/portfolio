import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { githubCityCanvas } from '@/content/github-city-canvas';
import { BUILD_SECONDS } from '@/features/home/github/engine/layout';
import type { Navigator } from '@/features/home/github/engine/nav/navigator';
import { type Tips, tips, WAIT_SECONDS } from './tips';

const START = BUILD_SECONDS + WAIT_SECONDS;
const keep = vi.fn();
let section: HTMLElement;
let made: Tips;
let listening: AbortController;

beforeEach(() => {
  keep.mockClear();
  section = document.body.appendChild(document.createElement('section'));
  made = tips({
    words: githubCityCanvas.en.tips,
    nav: () => ({ show: vi.fn(), keep }) as unknown as Navigator,
    still: () => false,
    visit: { seen: false },
  });
  section.append(made.element);
  listening = new AbortController();
  made.listen(section, listening.signal);
});

afterEach(() => {
  listening.abort();
  document.body.replaceChildren();
});

function finger(type: string, x: number, y: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperty(event, 'pointerType', { value: 'touch' });
  section.dispatchEvent(event);
}

const key = (target: Element, name: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));

describe('the tips of a reader who only passes by', () => {
  it.each([
    ['the wheel scrolls the page', () => section.dispatchEvent(new WheelEvent('wheel'))],
    [
      'a finger scrolls the page',
      () => {
        finger('pointerdown', 50, 200);
        finger('pointermove', 70, 140);
        finger('pointercancel', 70, 140);
      },
    ],
    ['Tab moves the focus', () => key(section, 'Tab')],
    [
      'Shift and Tab move the focus back',
      () => {
        key(section, 'Shift');
        key(section, 'Tab');
      },
    ],
    ['a key goes to another part of the page', () => key(document.body, 'a')],
  ])('still run when %s', (_name, act) => {
    act();
    expect(made.frame(START)).toBe(true);
    expect(keep).not.toHaveBeenCalled();
  });
});

describe('the tips of a reader who takes the city', () => {
  it.each([
    ['Ctrl and the wheel', () => section.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true }))],
    [
      'a sideways finger',
      () => {
        finger('pointerdown', 50, 200);
        finger('pointermove', 80, 205);
      },
    ],
    [
      'a tap',
      () => {
        finger('pointerdown', 50, 200);
        finger('pointerup', 50, 200);
      },
    ],
    ['an arrow on the city', () => key(section, 'ArrowLeft')],
    ['Escape from anywhere', () => key(document.body, 'Escape')],
  ])('end with %s, in the view of the tip', (_name, act) => {
    made.frame(START);
    act();
    expect(made.element.hidden).toBe(true);
    expect(keep).toHaveBeenCalledOnce();
  });

  it('move no camera when the reader acts before the first tip', () => {
    key(section, 'ArrowLeft');
    expect(made.holds()).toBe(false);
    expect(keep).not.toHaveBeenCalled();
  });
});
