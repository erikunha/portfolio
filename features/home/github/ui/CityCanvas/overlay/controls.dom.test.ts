import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { githubCityCanvas } from '@/content/github-city-canvas';
import type { Navigator } from '@/features/home/github/engine/nav/navigator';
import { cluster, keys, STEP } from './controls';

const words = githubCityCanvas.pt;
let asked: (string | number)[][];
const record =
  (name: string) =>
  (...values: number[]) => {
    asked.push([name, ...values]);
  };
const nav = () =>
  ({
    turn: record('turn'),
    slide: record('slide'),
    approach: record('approach'),
    home: record('home'),
    repaint: () => undefined,
  }) as unknown as Navigator;

const mount = () => {
  const made = cluster(words, nav);
  document.body.append(made.element);
  return made;
};
const named = (name: string) => screen.getByRole('button', { name });

beforeEach(() => {
  asked = [];
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('camera buttons', () => {
  it('moves the camera closer and farther, named in the page language', async () => {
    mount();
    await userEvent.click(named(words.closer));
    await userEvent.click(named(words.farther));
    expect(asked).toEqual([
      ['approach', STEP.approach],
      ['approach', -STEP.approach],
    ]);
    const group = screen.getByRole('group', { name: words.controls });
    expect(group.contains(named(words.closer))).toBe(true);
  });

  it('opens the pad from the keyboard and closes it with Escape, keeping the focus', async () => {
    mount();
    const toggle = named(words.pad);
    toggle.focus();
    await userEvent.keyboard('{Enter}');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(named(words.turnLeft));
    await userEvent.click(named(words.ahead));
    expect(asked).toEqual([
      ['turn', -STEP.turn, 0],
      ['slide', 0, STEP.walk],
    ]);
    await userEvent.keyboard('{Escape}');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  it.each([
    [words.turnLeft, 'turn', -STEP.turn, 0],
    [words.turnRight, 'turn', STEP.turn, 0],
    [words.tiltUp, 'turn', 0, -STEP.tilt],
    [words.tiltDown, 'turn', 0, STEP.tilt],
    [words.left, 'slide', -STEP.walk, 0],
    [words.right, 'slide', STEP.walk, 0],
    [words.ahead, 'slide', 0, STEP.walk],
    [words.back, 'slide', 0, -STEP.walk],
  ] as const)('sends the signed command for %s', async (name, command, across, vertical) => {
    mount();
    await userEvent.click(named(words.pad));
    await userEvent.click(named(name));
    expect(asked).toEqual([[command, across, vertical]]);
  });

  it('offers to go back once the camera is away, and to open a chosen building', async () => {
    const made = mount();
    made.away(true);
    await userEvent.click(named(words.home));
    let opened = 0;
    made.offer(() => {
      opened += 1;
    });
    await userEvent.click(named(words.openPull));
    expect(asked).toEqual([['home']]);
    expect(opened).toBe(1);
  });

  it('turns with the arrows, moves with Shift, and leaves other focus alone', async () => {
    const target = document.createElement('div');
    const inside = document.createElement('input');
    target.append(inside);
    target.tabIndex = 0;
    document.body.append(target);
    keys(target, nav, new AbortController().signal);
    target.focus();
    await userEvent.keyboard('{ArrowRight}{Shift>}{ArrowRight}{/Shift}+{Home}');
    inside.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(asked).toEqual([
      ['turn', STEP.turn, 0],
      ['slide', STEP.walk, 0],
      ['approach', STEP.approach],
      ['home'],
    ]);
  });
});
