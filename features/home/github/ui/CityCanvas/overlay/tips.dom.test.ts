import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { githubCityCanvas } from '@/content/github-city-canvas';
import { BUILD_SECONDS } from '@/features/home/github/engine/layout';
import type { Move, Navigator } from '@/features/home/github/engine/nav/navigator';
import { GESTURES, STEP_SECONDS, tips, WAIT_SECONDS } from './tips';

const words = githubCityCanvas.pt.tips;
const START = BUILD_SECONDS + WAIT_SECONDS;
let shown: (Move | null)[];
let kept: number;
const nav = () =>
  ({
    show: (move: Move | null) => {
      shown.push(move);
    },
    keep: () => {
      kept += 1;
    },
  }) as unknown as Navigator;

const make = (still = false, visit = { seen: false }) => {
  const made = tips({ words, nav, still: () => still, visit });
  document.body.append(made.element);
  return made;
};

beforeEach(() => {
  shown = [];
  kept = 0;
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('navigation tips', () => {
  it('shows one gesture at a time, moving the camera with it, after the city is built', () => {
    const made = make();
    expect(made.frame(0)).toBe(false);
    GESTURES.forEach((gesture, at) => {
      expect(made.frame(START + (at + 0.5) * STEP_SECONDS)).toBe(true);
      expect(made.element.textContent).toBe(words.pointer[gesture]);
    });
    expect(shown).toHaveLength(GESTURES.length);
    expect(made.frame(START + (GESTURES.length + 0.5) * STEP_SECONDS)).toBe(false);
    expect(made.element.hidden).toBe(true);
    expect(made.holds()).toBe(false);
  });

  it('lists every gesture at once, with the camera at rest, when motion is off', () => {
    const made = make(true);
    made.frame(0);
    expect(made.element.hasAttribute('data-still')).toBe(true);
    expect(made.element.children).toHaveLength(GESTURES.length);
    expect(shown).toEqual([]);
  });

  it('gives way to the visitor, keeping the view they see', async () => {
    const made = make();
    made.listen(document.body, new AbortController().signal);
    made.frame(START);
    await userEvent.click(document.body);
    expect(made.element.hidden).toBe(true);
    expect(shown.at(-1)).toBeNull();
    expect(kept).toBe(1);
  });

  it('runs once for each visit', () => {
    const visit = { seen: false };
    make(false, visit).frame(START);
    expect(make(false, visit).frame(START)).toBe(false);
  });
});
