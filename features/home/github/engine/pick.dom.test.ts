import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pulls } from '@/tests/support/city-pulls';
import { lens } from './camera';
import { layout } from './layout';
import { navigator } from './nav/navigator';
import { visit } from './pick';

const SIZE = { width: 800, height: 350 };
const city = layout(pulls(3), false);
const [building, other] = city.done;

function setup() {
  const host = document.body.appendChild(document.createElement('div'));
  const canvas = host.appendChild(document.createElement('canvas'));
  const captured = vi.fn();
  canvas.setPointerCapture = captured;
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, SIZE.width, SIZE.height);
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const picked = vi.fn();
  const nav = navigator(
    {
      moved: () => undefined,
      moving: () => undefined,
      picked,
      framed: () => undefined,
      ready: () => undefined,
    },
    () => true,
  );
  const play = { clock: 0, held: 0, previous: 0, step: -1, on: false, seen: true, begun: true };
  const scene = {
    canvas,
    city,
    play,
    view: {
      ...SIZE,
      ratio: 1,
      narrow: false,
      lens: lens(SIZE.width, SIZE.height, false),
      shade: [],
    },
    repaint: () => undefined,
    signal: new AbortController().signal,
  };
  const { input, pilot } = nav.drive(scene);
  input.aim = () => (input.x < 200 ? building : other) ?? null;
  const user = userEvent.setup();
  const at = (clientX = 100, clientY = 100) => ({ target: canvas, coords: { clientX, clientY } });
  const drag = (dx: number, dy: number, key = 'MouseLeft') =>
    user.pointer([
      { ...at(), keys: `[${key}>]` },
      { ...at(100 + dx, 100 + dy), pointerName: key === 'TouchA' ? key : 'mouse' },
      { keys: `[/${key}]` },
    ]);
  return { canvas, captured, input, open, picked, play, nav, user, at, drag, scene, pilot };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('city pointer', () => {
  it('opens the selected building on a primary click', async () => {
    const { user, at, picked, open, play } = setup();
    await user.pointer({ ...at(), keys: '[MouseLeft]' });
    expect(picked).toHaveBeenCalledExactlyOnceWith(building);
    expect(city.all[play.step]).toBe(building);
    expect(open).toHaveBeenCalledExactlyOnceWith(
      `https://github.com/erikunha/portfolio/pull/${building?.pull.number}`,
      '_blank',
      'noopener',
    );
  });

  it('opens a primary click even immediately after a secondary click', async () => {
    const { user, at, open } = setup();
    await user.pointer({ ...at(), keys: '[MouseRight][MouseLeft]' });
    expect(open).toHaveBeenCalledExactlyOnceWith(
      `https://github.com/erikunha/portfolio/pull/${building?.pull.number}`,
      '_blank',
      'noopener',
    );
  });

  it('opens nothing for the secondary and middle buttons', async () => {
    const { user, at, open } = setup();
    await user.pointer({ ...at(), keys: '[MouseMiddle][MouseRight]' });
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the chosen building after the finger leaves and zooms in on a double tap', async () => {
    const { user, at, input, nav, picked, play, open } = setup();
    const tap = () => user.pointer({ ...at(), keys: '[TouchA]' });
    await tap();
    expect(city.all[play.step]).toBe(building);
    expect(input.x).toBeGreaterThanOrEqual(0);
    expect(open).not.toHaveBeenCalled();
    const before = nav.pose();
    await tap();
    expect(picked).toHaveBeenLastCalledWith(building);
    expect(nav.pose()?.zoom).toBeLessThan(before?.zoom ?? 0);
    expect(nav.pose()).toMatchObject({ x: building?.x, z: building?.z });
    expect(open).not.toHaveBeenCalled();
  });

  it('pins and zooms to the second building when a double tap crosses a boundary', async () => {
    const { user, at, nav, picked, play } = setup();
    await user.pointer({ ...at(199), keys: '[TouchA]' });
    const before = nav.pose();
    await user.pointer({ ...at(201), keys: '[TouchA]' });
    expect(nav.pose()?.zoom).toBeLessThan(before?.zoom ?? 0);
    expect(nav.pose()).toMatchObject({ x: other?.x, z: other?.z });
    expect(picked).toHaveBeenLastCalledWith(other);
    expect(city.all[play.step]).toBe(other);
  });

  it('retires the tap and its open action when the slider takes over', async () => {
    const { user, at, input, picked, scene, pilot } = setup();
    await user.pointer({ ...at(), keys: '[TouchA]' });
    expect(picked).toHaveBeenLastCalledWith(building);
    if (!other) throw new Error('missing second building');
    pilot?.seek?.(other, { lens: scene.view.lens, width: SIZE.width, floor: SIZE.height });
    expect(picked).toHaveBeenLastCalledWith(null);
    expect(input).toMatchObject({ x: -1, y: -1, hot: null });
  });

  it('dismisses the previous open action and touch position on a new canvas', async () => {
    const { user, at, nav, picked, scene } = setup();
    await user.pointer({ ...at(), keys: '[TouchA]' });
    expect(picked).toHaveBeenLastCalledWith(building);
    const canvas = document.createElement('canvas');
    scene.canvas.replaceWith(canvas);
    const { input } = nav.drive({ ...scene, canvas, play: { ...scene.play, step: -1 } });
    expect(picked).toHaveBeenLastCalledWith(null);
    expect(input).toMatchObject({ x: -1, y: -1, hot: null });
  });

  it('pans and zooms with two fingers without turning or opening a pull request', async () => {
    const { user, at, canvas, captured, input, nav, picked, open } = setup();
    await user.pointer([
      { ...at(), keys: '[TouchA>]' },
      { ...at(200), keys: '[TouchB>]' },
      { ...at(300), pointerName: 'TouchB' },
    ]);
    const first = captured.mock.calls[0]?.[0];
    canvas.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: first, pointerType: 'touch' }),
    );
    await user.pointer({ keys: '[/TouchA][/TouchB]' });
    expect(input.down).toBe(false);
    expect(nav.pose()?.turn).toBe(0);
    expect(nav.pose()?.x).toBeLessThan(0);
    expect(nav.pose()?.zoom).toBeLessThan(1);
    expect(picked).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it.each(['MouseRight', 'MouseMiddle'])('slides without turning on a %s drag', async (key) => {
    const { drag, nav, input, open } = setup();
    await drag(200, 0, key);
    expect(input.down).toBe(false);
    expect(nav.pose()?.turn).toBe(0);
    expect(nav.pose()?.x).toBeLessThan(0);
    expect(open).not.toHaveBeenCalled();
  });

  it('uses the building under the finger at release and zooms on the second tap', async () => {
    const { user, at, picked, open, nav, input } = setup();
    await user.pointer({ ...at(), keys: '[TouchA>]' });
    input.aim = () => other ?? null;
    await user.pointer({ keys: '[/TouchA]' });
    expect(picked).toHaveBeenCalledExactlyOnceWith(other);
    expect(open).not.toHaveBeenCalled();
    await user.pointer({ ...at(), keys: '[TouchA]' });
    expect(nav.pose()?.zoom).toBeLessThan(1);
    expect(open).not.toHaveBeenCalled();
  });

  it('forgets the point when a swipe scrolls the page', async () => {
    const { canvas, user, at, input } = setup();
    await user.pointer({ ...at(), keys: '[TouchA>]' });
    canvas.dispatchEvent(
      new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }),
    );
    expect(input).toMatchObject({ x: -1, y: -1, down: false });
  });

  it('turns the city by the drag and does not open after it', async () => {
    const { drag, nav, picked, open } = setup();
    await drag(200, 0);
    expect(nav.pose()?.turn).toBeGreaterThan(0);
    expect(picked).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it.each(['mouse', 'pen'])(
    'turns and tilts on a diagonal %s drag past the click threshold',
    (pointerType) => {
      const { canvas, nav, input, picked } = setup();
      const send = (type: string, point: number) =>
        canvas.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerType,
            pointerId: 7,
            clientX: point,
            clientY: point,
          }),
        );
      send('pointerdown', 100);
      send('pointermove', 101);
      expect(nav.pose()).toMatchObject({ turn: 0, tilt: 0 });
      expect(input.taken).toBe(false);
      send('pointermove', 110);
      send('pointerup', 110);
      const pose = nav.pose();
      if (!pose) throw new Error('no camera');
      expect(pose.turn).toBeGreaterThan(0);
      expect(pose.tilt).toBeCloseTo(-pose.turn);
      expect(input.taken).toBe(true);
      expect(picked).not.toHaveBeenCalled();
    },
  );

  it('keeps the angle after the pointer is released and gone', async () => {
    const { drag, nav, user, at, input } = setup();
    await drag(100, -40);
    const turned = nav.pose();
    await user.pointer([at(500, 300), { target: document.body }]);
    expect(turned?.tilt).toBeGreaterThan(0);
    expect(input).toMatchObject({ x: -1, y: -1, down: false });
    expect(nav.pose()).toEqual(turned);
  });

  it('turns by a finger without tilting, so that finger still scrolls the page', async () => {
    const { drag, nav, input } = setup();
    await drag(80, 60, 'TouchA');
    expect(nav.pose()?.turn).toBeGreaterThan(0);
    expect(nav.pose()?.tilt).toBe(0);
    expect(input.taken).toBe(true);
  });

  it('leaves the camera to itself when a swipe only scrolls the page', async () => {
    const { canvas, user, at, input, nav } = setup();
    await user.pointer([
      { ...at(), keys: '[TouchA>]' },
      { ...at(102, 150), pointerName: 'TouchA' },
    ]);
    canvas.dispatchEvent(
      new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }),
    );
    expect(nav.pose()).toMatchObject({ turn: 0, tilt: 0 });
    expect(input.taken).toBe(false);
  });

  it('opens nothing for a vertical drag', async () => {
    const { drag, nav, picked, open } = setup();
    await drag(0, 200);
    expect(nav.pose()?.tilt).toBeLessThan(0);
    expect(picked).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('selects what is under a click even before the next frame is painted', async () => {
    const { user, at, input, picked, open } = setup();
    input.hot = building ?? null;
    await user.pointer({ ...at(300), keys: '[MouseLeft]' });
    expect(picked).toHaveBeenCalledExactlyOnceWith(other);
    expect(open).toHaveBeenCalledExactlyOnceWith(
      `https://github.com/erikunha/portfolio/pull/${other?.pull.number}`,
      '_blank',
      'noopener',
    );
  });

  it('selects another building than the card shows on a quick tap without opening it', async () => {
    const { user, at, picked, open, play } = setup();
    await user.pointer({ ...at(), keys: '[TouchA]' });
    await user.pointer({ ...at(300), keys: '[TouchA]' });
    expect(picked).toHaveBeenLastCalledWith(other);
    expect(city.all[play.step]).toBe(other);
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the pointer it was pressed with, so that the drag goes on outside the canvas', async () => {
    const { captured, user, at, nav } = setup();
    await user.pointer({ ...at(), keys: '[MouseLeft>]' });
    expect(captured).toHaveBeenCalledWith(1);
    await user.pointer([at(900), { keys: '[/MouseLeft]' }]);
    expect(nav.pose()?.turn).toBeGreaterThan(0);
  });
});

describe('visiting a pull request', () => {
  it.each([
    [building, 3],
    [other, 2],
  ] as const)('opens the chosen pull request in a separate tab', (chosen, number) => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    visit(chosen);
    expect(open).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(new RegExp(`/pull/${number}$`)),
      '_blank',
      'noopener',
    );
  });

  it('opens the pull request in its own repository, as two can share a number', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    if (!building) throw new Error('no building');
    visit({ ...building, pull: { ...building.pull, repo: 'ledgerlens' } });
    expect(open).toHaveBeenCalledExactlyOnceWith(
      'https://github.com/erikunha/ledgerlens/pull/3',
      '_blank',
      'noopener',
    );
  });

  it('opens nothing without a building', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    visit(undefined);
    expect(open).not.toHaveBeenCalled();
  });
});
