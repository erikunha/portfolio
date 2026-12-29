import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gestures } from './gestures';

const LONG_PAST_THE_HOLD_MS = 400;

function touching() {
  const stage = document.body.appendChild(document.createElement('div'));
  const canvas = stage.appendChild(document.createElement('canvas'));
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
  const view = { width: 400, height: 400 };
  const hands = {
    scene: { canvas, view, repaint: vi.fn(), signal: new AbortController().signal },
    input: { x: -1, y: -1, moved: 0, down: false },
    turn: vi.fn(),
    slide: vi.fn(),
    approach: vi.fn(),
    fling: vi.fn(),
    interrupt: vi.fn(),
    perPixel: () => 1,
  };
  gestures(hands as unknown as Parameters<typeof gestures>[0]);
  const send = (type: string, y: number, at: number, x = 50) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
    });
    Object.defineProperties(event, {
      pointerType: { value: 'touch' },
      pointerId: { value: 1 },
      timeStamp: { value: at },
    });
    canvas.dispatchEvent(event);
  };
  const pageScrolls = () => {
    const event = new Event('touchmove', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', { value: [{}] });
    return canvas.dispatchEvent(event);
  };
  return { hands, send, pageScrolls };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('one finger on the city', () => {
  it('scrolls the page on a swipe, also when a busy browser reads the swipe late', () => {
    const { send, pageScrolls } = touching();
    send('pointerdown', 200, 1000);
    vi.advanceTimersByTime(LONG_PAST_THE_HOLD_MS);
    send('pointermove', 150, 1040);
    expect(pageScrolls()).toBe(true);
  });

  it('tilts the city and keeps the page still after a real hold', () => {
    const { hands, send, pageScrolls } = touching();
    send('pointerdown', 200, 1000);
    vi.advanceTimersByTime(LONG_PAST_THE_HOLD_MS);
    send('pointermove', 150, 1000 + LONG_PAST_THE_HOLD_MS);
    expect(pageScrolls()).toBe(false);
    expect(hands.turn).toHaveBeenLastCalledWith(expect.closeTo(0), expect.any(Number));
    expect(hands.turn.mock.lastCall?.[1]).not.toBe(0);
  });

  it('leaves no building under the finger once a swipe scrolls the page', () => {
    const { hands, send } = touching();
    send('pointerdown', 200, 1000);
    send('pointercancel', 200, 1050);
    expect(hands.input).toMatchObject({ x: -1, y: -1, down: false });
  });

  it('leaves no building under the finger once a drag ends', () => {
    const { hands, send } = touching();
    send('pointerdown', 200, 1000);
    send('pointermove', 150, 1040);
    send('pointerup', 150, 1080);
    expect(hands.input).toMatchObject({ x: -1, y: -1, down: false });
  });

  it('leaves the camera alone while a swipe that drifts sideways scrolls the page', () => {
    const { hands, send } = touching();
    send('pointerdown', 200, 1000);
    send('pointermove', 180, 1016, 58);
    send('pointermove', 140, 1032, 66);
    send('pointerup', 140, 1040, 66);
    expect(hands.turn).not.toHaveBeenCalled();
    expect(hands.fling).not.toHaveBeenCalled();
  });

  it('turns the city under a sideways finger, also when it drifts down', () => {
    const { hands, send } = touching();
    send('pointerdown', 200, 1000);
    send('pointermove', 212, 1016, 90);
    expect(hands.turn).toHaveBeenCalledOnce();
  });

  it('keeps the building of a finger that rested and lifted in place', () => {
    const { hands, send } = touching();
    send('pointerdown', 200, 1000);
    vi.advanceTimersByTime(LONG_PAST_THE_HOLD_MS);
    send('pointerup', 200, 1000 + LONG_PAST_THE_HOLD_MS);
    expect(hands.input).toMatchObject({ x: 50, y: 200, down: false });
  });
});
