import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { githubCityCanvas } from '@/content/github-city-canvas';
import { lens, project } from '@/features/home/github/engine/camera';
import { framePainter } from '@/features/home/github/engine/frame';
import type { Shot } from '@/features/home/github/engine/gl';
import { layout } from '@/features/home/github/engine/layout';
import { picker } from '@/features/home/github/engine/pick';
import { pulls } from '@/tests/support/city-pulls';
import { overlay } from './overlay';

const minute = 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

function picture() {
  const section = document.body.appendChild(document.createElement('section'));
  section.className = 'github-city';
  const surface = section.appendChild(document.createElement('div'));
  const canvas = surface.appendChild(document.createElement('canvas'));
  const host = section.appendChild(document.createElement('div'));
  const range = section.appendChild(document.createElement('input'));
  range.type = 'range';
  const width = 1000;
  const height = 600;
  canvas.setPointerCapture = vi.fn();
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
  const view = {
    width,
    height,
    narrow: false,
    ratio: 1,
    shade: [],
    lens: lens(width, height, false),
  };
  const city = layout(
    pulls(12).map((pull, index) => (index ? pull : { ...pull, day: '2026-04-01' })),
    false,
  );
  const play = { clock: 0, held: 0, previous: 0, step: -1, on: true, seen: true, begun: true };
  const layer = overlay({ host, surface, locale: 'en', still: () => !play.on });
  let controller = new AbortController();
  const drive = () =>
    layer.drive({
      canvas,
      city,
      play,
      view,
      signal: controller.signal,
      repaint: () => undefined,
    });
  const { input, pilot } = drive();
  const resize = () => {
    controller.abort();
    controller = new AbortController();
    drive();
  };
  const draw = vi.fn<(shot: Shot) => void>();
  const paint = framePainter({
    canvas,
    city,
    play,
    input,
    pilot,
    pick: picker(city, view.lens),
    stage: { lens: view.lens, width, floor: height },
    gpu: { live: () => true, coarsen: vi.fn(), build: vi.fn(), stop: vi.fn(), draw },
    showCard: vi.fn(),
    count: vi.fn(),
  });
  const frame = (ms: number) => {
    vi.advanceTimersByTime(ms);
    if (play.on) play.clock += ms;
    paint();
    const shot = draw.mock.lastCall?.[0];
    if (!shot) throw new Error('Missing frame');
    return { ...shot.cam, dimmed: shot.dimmed, hot: shot.hot };
  };
  frame(12_000);
  const user = userEvent.setup();
  const dispose = () => {
    controller.abort();
    layer.destroy();
  };
  return { user, surface, canvas, range, play, view, city, frame, resize, dispose };
}

it('flies home after a full minute of keyboard inactivity and resumes the tour with focus intact', async () => {
  const { surface, user, frame, dispose } = picture();
  surface.focus();
  await user.keyboard('+');
  const close = frame(2000);
  expect(close.zoom).toBeLessThan(1);
  expect(frame(minute - 2001).zoom).toBe(close.zoom);
  expect(frame(1).zoom).toBe(close.zoom);
  const returning = frame(100);
  expect(returning.zoom).toBeGreaterThan(close.zoom);
  expect(returning.zoom).toBeLessThan(1);
  expect(frame(2000).zoom).toBe(1);
  const home = frame(100);
  expect(frame(1000).heading).toBeGreaterThan(home.heading);
  expect(surface).toHaveFocus();
  await user.keyboard('+');
  expect(frame(2000).zoom).toBeLessThan(1);
  frame(minute);
  expect(frame(2000).zoom).toBe(1);
  dispose();
});

it('clears a pinned building, the pointer and the selected month after the last movement', async () => {
  const { user, canvas, play, view, city, frame, dispose } = picture();
  const cam = frame(100);
  const building = city.done[0];
  if (!building) throw new Error('Missing building');
  const spot = { x: 0, y: 0 };
  project(view.lens, cam, [building.x, 5, building.z], spot);
  await user.pointer({
    target: canvas,
    coords: { clientX: spot.x, clientY: spot.y },
    keys: '[TouchA]',
  });
  expect(play.step).toBeGreaterThanOrEqual(0);
  expect(frame(100).hot).toBeTruthy();
  const month = screen.getByRole('button', { name: /apr/i });
  await user.click(month);
  expect(frame(2000).dimmed).toBe(1);
  frame(50_000);
  await user.pointer({ target: canvas, coords: { clientX: spot.x + 1, clientY: spot.y } });
  expect(frame(10_000).dimmed).toBe(1);
  expect(month).toHaveAttribute('aria-pressed', 'true');
  frame(50_000);
  expect(month).toHaveAttribute('aria-pressed', 'false');
  expect(play.step).toBe(-1);
  expect(frame(2000)).toMatchObject({ hot: null, dimmed: 0, zoom: 1 });
  dispose();
});

it('keeps a touch drag in progress and counts a new minute from release', async () => {
  const { user, canvas, frame, dispose } = picture();
  await user.pointer([
    { target: canvas, keys: '[TouchA>]', coords: { clientX: 100, clientY: 100 } },
    { pointerName: 'TouchA', coords: { clientX: 200, clientY: 100 } },
  ]);
  const held = frame(2000);
  expect(frame(minute).heading).toBe(held.heading);
  await user.pointer({ keys: '[/TouchA]' });
  const released = frame(2000);
  expect(frame(minute - 2001).heading).toBe(released.heading);
  frame(1);
  expect(frame(2000).heading).not.toBe(released.heading);
  dispose();
});

it('counts from the last wheel movement across a resize', () => {
  const { canvas, frame, resize, dispose } = picture();
  const zoom = () =>
    canvas.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        deltaY: -100,
      }),
    );
  zoom();
  frame(40_000);
  zoom();
  const close = frame(10_000);
  expect(close.zoom).toBeLessThan(1);
  resize();
  expect(frame(49_999).zoom).toBe(close.zoom);
  frame(1);
  expect(frame(2000).zoom).toBe(1);
  dispose();
});

it('finishes the automatic return and resumes the tour after a resize in flight', async () => {
  const { surface, user, frame, resize, dispose } = picture();
  surface.focus();
  await user.keyboard('+');
  const close = frame(2000);
  frame(minute);
  const returning = frame(100);
  expect(returning.zoom).toBeGreaterThan(close.zoom);
  expect(returning.zoom).toBeLessThan(1);
  resize();
  expect(frame(16).zoom).toBe(returning.zoom);
  expect(frame(2000).zoom).toBe(1);
  const home = frame(100);
  expect(frame(1000).heading).toBeGreaterThan(home.heading);
  dispose();
});

it('freezes the automatic return when motion stops, including later pointer repaints', async () => {
  const { surface, user, canvas, play, frame, dispose } = picture();
  surface.focus();
  await user.keyboard('+');
  const close = frame(2000);
  frame(minute);
  const returning = frame(100);
  expect(returning.zoom).toBeGreaterThan(close.zoom);
  expect(returning.zoom).toBeLessThan(1);
  play.on = false;
  expect(frame(16).zoom).toBe(returning.zoom);
  await user.pointer({ target: canvas, coords: { clientX: 100, clientY: 100 } });
  expect(frame(2000).zoom).toBe(returning.zoom);
  play.on = true;
  expect(frame(16).zoom).toBeLessThan(1);
  expect(frame(2000).zoom).toBe(1);
  dispose();
});

it('keeps a new wheel zoom when the reader interrupts the automatic return', async () => {
  const { user, surface, canvas, frame, dispose } = picture();
  surface.focus();
  await user.keyboard('+');
  frame(2000);
  frame(minute);
  const returning = frame(100);
  canvas.dispatchEvent(
    new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      ctrlKey: true,
      deltaY: -100,
    }),
  );
  expect(frame(2000).zoom).toBeLessThan(returning.zoom);
  dispose();
});

it('keeps the focused Open button and its selected building until the reader leaves', async () => {
  const { user, canvas, view, city, frame, play, dispose } = picture();
  const cam = frame(100);
  const building = city.done[0];
  if (!building) throw new Error('Missing building');
  const spot = { x: 0, y: 0 };
  project(view.lens, cam, [building.x, 5, building.z], spot);
  await user.pointer({
    target: canvas,
    coords: { clientX: spot.x, clientY: spot.y },
    keys: '[TouchA]',
  });
  frame(100);
  const words = githubCityCanvas.en;
  screen.getByRole('button', { name: words.pad }).focus();
  await user.tab();
  const open = screen.getByRole('button', { name: words.openPull });
  expect(open).toHaveFocus();
  expect(open.matches(':focus-visible')).toBe(true);
  frame(minute);
  expect(open).toBeVisible();
  expect(open).toHaveFocus();
  expect(play.step).toBeGreaterThanOrEqual(0);
  await user.tab({ shift: true });
  expect(screen.getByRole('button', { name: words.pad })).toHaveFocus();
  frame(minute);
  expect(play.step).toBe(-1);
  dispose();
});

it('stops the automatic return when the reader tabs to Back during the flight', async () => {
  const { user, surface, frame, dispose } = picture();
  const words = githubCityCanvas.en;
  surface.focus();
  await user.keyboard('+');
  frame(2000);
  frame(minute);
  const returning = frame(100);
  screen.getByRole('button', { name: words.pad }).focus();
  await user.tab();
  const back = screen.getByRole('button', { name: words.home });
  expect(back).toHaveFocus();
  expect(frame(2000).zoom).toBe(returning.zoom);
  expect(back).toHaveAttribute('data-away');
  dispose();
});

it('keeps the focused Back button available and resumes after a mouse zoom', async () => {
  const { user, surface, frame, dispose } = picture();
  const words = githubCityCanvas.en;
  surface.focus();
  await user.keyboard('+');
  const close = frame(2000);
  screen.getByRole('button', { name: words.pad }).focus();
  await user.tab();
  const back = screen.getByRole('button', { name: words.home });
  expect(back).toHaveFocus();
  expect(back.matches(':focus-visible')).toBe(true);
  frame(minute);
  expect(frame(2000).zoom).toBe(close.zoom);
  expect(back).toHaveFocus();
  expect(back).toHaveAttribute('data-away');
  await user.click(screen.getByRole('button', { name: words.closer }));
  expect(frame(1000).zoom).toBeLessThan(close.zoom);
  frame(minute);
  expect(frame(2000).zoom).toBe(1);
  dispose();
});

it('keeps the accessible slider selection and respects motion off and teardown', async () => {
  const { surface, user, play, range, frame, dispose } = picture();
  surface.focus();
  await user.keyboard('+');
  const close = frame(2000);
  range.focus();
  play.step = 1;
  expect(frame(minute).zoom).toBe(close.zoom);
  expect(play.step).toBe(1);
  expect(range).toHaveFocus();
  range.blur();
  play.on = false;
  expect(frame(minute).zoom).toBe(close.zoom);
  play.on = true;
  frame(100);
  expect(frame(2000).zoom).toBe(1);
  await user.keyboard('{Tab}');
  surface.focus();
  await user.keyboard('+');
  expect(frame(2000).zoom).toBe(close.zoom);
  dispose();
  expect(frame(minute).zoom).toBe(close.zoom);
});
