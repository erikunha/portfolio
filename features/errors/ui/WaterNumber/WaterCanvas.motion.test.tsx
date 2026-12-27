import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMotion } from '@/lib/motion/motion';
import { WaterNumber } from './index';

let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
let now = 0;

const context = new Proxy(
  {},
  { get: () => () => ({ addColorStop: () => undefined }), set: () => true },
) as CanvasRenderingContext2D;

const canvases = () => document.getElementsByTagName('canvas');

function screen() {
  return render(
    <main>
      <WaterNumber code="404" />
    </main>,
  );
}

const wrapper = (view: ReturnType<typeof screen>) =>
  view.container.firstElementChild?.firstElementChild;

function frame() {
  const due = [...frames.values()];
  frames = new Map();
  now += 40;
  for (const run of due) run(now);
}

async function drawing(view: ReturnType<typeof screen>) {
  await waitFor(() => expect(frames.size).toBe(1));
  frame();
  expect(wrapper(view)).toHaveAttribute('data-drawing');
}

beforeEach(() => {
  frames = new Map();
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frames.set(++nextFrame, run);
    return nextFrame;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([
    new DOMRect(0, 0, 100, 100),
  ] as unknown as DOMRectList);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  delete document.body.dataset.motion;
});

describe('the water number and the MOTION switch', () => {
  it('starts no canvas while motion is off', async () => {
    applyMotion(false);

    screen();
    await act(() => vi.dynamicImportSettled());

    expect(canvases()).toHaveLength(0);
    expect(frames.size).toBe(0);
  });

  it('draws over the digits while motion is on', async () => {
    applyMotion(true);

    await drawing(screen());

    expect(canvases()).toHaveLength(1);
  });

  it('starts nothing when the screen leaves before the scene arrives', async () => {
    applyMotion(true);

    screen().unmount();
    await act(() => vi.dynamicImportSettled());

    expect(frames.size).toBe(0);
  });

  it('follows the switch in both directions', async () => {
    applyMotion(false);
    const view = screen();

    act(() => applyMotion(true));
    await drawing(view);

    act(() => applyMotion(false));
    expect(canvases()).toHaveLength(0);
    expect(frames.size).toBe(0);
    expect(wrapper(view)).not.toHaveAttribute('data-drawing');

    act(() => applyMotion(true));
    await drawing(view);
  });
});
