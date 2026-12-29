import { afterEach, expect, it, vi } from 'vitest';
import { lens } from '../camera';
import { layout } from '../layout';
import { idle } from '../pick';
import { gestures } from './gestures';

afterEach(() => {
  document.body.replaceChildren();
});

function cityLayers() {
  const root = document.body.appendChild(document.createElement('div'));
  root.className = 'city-canvas';
  const surface = root.appendChild(document.createElement('div'));
  surface.className = 'city-canvas-surface';
  const canvas = surface.appendChild(document.createElement('canvas'));
  const overlay = root.appendChild(document.createElement('div'));
  overlay.className = 'city-overlay';
  const label = overlay
    .appendChild(document.createElement('button'))
    .appendChild(document.createElement('span'));
  const layer = root.appendChild(document.createElement('div'));
  layer.className = 'city-canvas-layer';
  const link = layer.appendChild(document.createElement('a'));
  link.href = '/';
  const title = link.appendChild(document.createElement('div'));

  const controller = new AbortController();
  const approach = vi.fn<(amount: number) => void>();
  gestures({
    scene: {
      canvas,
      city: layout([], false),
      view: {
        width: 400,
        height: 400,
        ratio: 1,
        narrow: false,
        lens: lens(400, 400, false),
        shade: [],
      },
      play: { clock: 0, held: 0, previous: 0, step: -1, on: false, seen: false, begun: false },
      repaint: vi.fn(),
      signal: controller.signal,
    },
    input: idle(),
    approach,
    turn: vi.fn(),
    slide: vi.fn(),
    fling: vi.fn(),
    interrupt: vi.fn(),
    select: vi.fn(),
    dive: vi.fn(),
    perPixel: () => 1,
  });
  return { label, title, controller, approach };
}

function wheel(target: HTMLElement, modifiers: WheelEventInit) {
  const event = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    deltaY: -100,
    ...modifiers,
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

it.each([
  { target: 'label', modifiers: { ctrlKey: true } },
  { target: 'label', modifiers: { metaKey: true } },
  { target: 'title', modifiers: { ctrlKey: true } },
  { target: 'title', modifiers: { metaKey: true } },
] as const)('zooms over the $target with $modifiers', ({ target, modifiers }) => {
  const layers = cityLayers();
  expect(wheel(layers[target], modifiers)).toBe(true);
  expect(layers.approach).toHaveBeenCalledTimes(1);
  expect(layers.approach.mock.calls[0]?.[0]).toBeGreaterThan(0);

  layers.controller.abort();
  expect(wheel(layers[target], modifiers)).toBe(false);
  expect(layers.approach).toHaveBeenCalledTimes(1);
});

it('allows plain wheel scrolling over the label and card link', () => {
  const { label, title, approach } = cityLayers();
  expect(wheel(label, {})).toBe(false);
  expect(wheel(title, {})).toBe(false);
  expect(approach).not.toHaveBeenCalled();
});
