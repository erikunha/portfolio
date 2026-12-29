import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '@/features/home/github/ui/CityCanvas/overlay/overlay';
import { pulls } from '@/tests/support/city-pulls';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installResizeObserver } from '@/tests/support/resize-observer';
import { installFakeWebgl } from '@/tests/support/webgl';
import { type CityOptions, type CityParts, mountCity } from './city';
import { layout, risen } from './layout';
import { navigator } from './nav/navigator';

const ON_STAGE = { width: 800, height: 350 };

function page(): CityParts & { surface: HTMLDivElement } {
  const root = document.createElement('div');
  const surface = document.createElement('div');
  const make = (tag: string) => root.appendChild(document.createElement(tag));
  surface.append(document.createElement('canvas'));
  root.append(surface);
  const range = document.createElement('input');
  range.type = 'range';
  root.append(range);
  document.body.append(root);
  return {
    root,
    surface,
    range,
    layer: make('div'),
    line: make('i'),
    box: make('div'),
    head: make('div'),
    title: make('div'),
    foot: make('div'),
    said: make('output'),
  };
}

const options = (change: Partial<CityOptions> = {}): CityOptions => ({
  pulls: pulls(40, 1),
  checks: 360,
  until: '2026-12-26',
  locale: 'en-US',
  words: {
    open: 'open',
    soFar: ' so far',
    file: ' file',
    files: ' files',
    line: ' line',
    lines: ' lines',
  },
  narrow: () => false,
  motion: (apply) => {
    apply(true);
    return () => undefined;
  },
  state: {},
  drive: navigator(
    {
      moved: () => undefined,
      moving: () => undefined,
      picked: () => undefined,
      framed: () => undefined,
      ready: () => undefined,
    },
    () => false,
  ).drive,
  ...change,
});

let gl: ReturnType<typeof installFakeWebgl>;
let sight: ReturnType<typeof installIntersectionObserver>;

beforeEach(() => {
  vi.useFakeTimers();
  gl = installFakeWebgl(ON_STAGE);
  sight = installIntersectionObserver();
  installResizeObserver();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const settle = () => vi.advanceTimersByTimeAsync(100);
const stageCanvas = () => {
  const [canvas] = sight.latest().observed;
  if (!canvas) throw new Error('nothing is observed');
  return canvas;
};
const show = () => sight.intersectAll(stageCanvas(), true);
const enter = (target: Element) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

describe('mounted city', () => {
  it('draws on the canvas it was given and swaps none under a reader', async () => {
    const parts = page();
    const surface = parts.root.firstElementChild;
    const given = surface?.firstElementChild;
    mountCity(parts, options());
    await settle();
    show();
    await settle();
    expect(surface?.firstElementChild).toBe(given);
    expect(stageCanvas()).toBe(given);
  });

  it('says so instead of showing a dead stage without WebGL2', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const parts = page();
    mountCity(parts, options());
    await settle();
    expect(parts.root.dataset['city']).toBe('none');
  });

  it('says so when the data cannot be built', async () => {
    const parts = page();
    const [first] = pulls(1);
    if (!first) throw new Error('no pull');
    const unnamed = { ...first, repo: undefined as never };
    mountCity(parts, options({ pulls: [unnamed, { ...unnamed, number: 2 }] }));
    await settle();
    expect(parts.root.dataset['city']).toBe('none');
  });

  it('draws once it is on the screen and names the range value', async () => {
    const parts = page();
    mountCity(parts, options());
    await settle();
    expect(gl.calls).not.toContain('drawArraysInstanced');
    show();
    await settle();
    expect(gl.calls).toContain('drawArraysInstanced');
    expect(parts.range.max).toBe('40');
    expect(parts.range.getAttribute('aria-valuetext')).toMatch(
      /^#41 [A-Z][a-z]{2} \d{1,2}(, \d{4})?, 3 so far$/,
    );
  });
});

const draws = () => gl.calls.filter((call) => call === 'drawArraysInstanced').length;
const off: CityOptions['motion'] = (apply) => {
  apply(false);
  return () => undefined;
};
const contextEvent = (type: string) =>
  stageCanvas().dispatchEvent(new Event(type, { cancelable: true }));

describe('mounted city with motion off', () => {
  it('paints again when a lost context comes back', async () => {
    mountCity(page(), options({ motion: off }));
    await settle();
    show();
    await settle();
    gl.setLost(true);
    contextEvent('webglcontextlost');
    gl.setLost(false);
    const before = draws();
    contextEvent('webglcontextrestored');
    await settle();
    expect(draws()).toBeGreaterThan(before);
  });

  it('holds a picture in which every open pull request has risen', async () => {
    const state: CityOptions['state'] = {};
    const data = pulls(30, 6);
    const stop = mountCity(page(), options({ pulls: data, motion: off, state }));
    await settle();
    stop();
    const seconds = (state.clock ?? 0) / 1000;
    for (const building of layout(data, false).wip) {
      expect(risen(building, seconds)).toBeCloseTo(1);
    }
  });
});

describe('mounted city, once running', () => {
  it('steps through the pull requests and opens the chosen one on Enter', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const parts = page();
    mountCity(parts, options());
    await settle();
    show();
    parts.range.value = '39';
    parts.range.dispatchEvent(new Event('input'));
    await settle();
    expect(parts.range.getAttribute('aria-valuetext')).toMatch(
      /^#40 [A-Z][a-z]{2} \d{1,2}(, \d{4})?, \d+ files · \d+ lines$/,
    );
    expect(parts.said.textContent).toContain('#40');
    enter(parts.range);
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/pull\/40$/), '_blank', 'noopener');
  });

  it('opens the pull request of the range value even before any other key', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const parts = page();
    mountCity(parts, options());
    await settle();
    enter(parts.range);
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/pull\/41$/), '_blank', 'noopener');
  });

  it('keeps the card clear of the step control while it has the focus', async () => {
    const parts = page();
    const scene = document.body.appendChild(document.createElement('div'));
    scene.className = 'github-city';
    const copy = scene.appendChild(document.createElement('div'));
    copy.setAttribute('data-city-copy', '');
    Object.defineProperty(copy, 'offsetTop', { value: 30 });
    Object.defineProperties(parts.range, { offsetTop: { value: 12 }, offsetHeight: { value: 44 } });
    scene.append(parts.root);
    mountCity(parts, options({ motion: off }));
    await settle();
    show();
    await settle();
    parts.range.focus();
    await settle();
    expect(parts.box.style.transform).toMatch(/, 64px\)$/);
    parts.range.blur();
    await settle();
    expect(parts.box.style.transform).toMatch(/, 10px\)$/);
  });

  it('keeps the card above the text that lies over the picture', async () => {
    const parts = page();
    const scene = document.body.appendChild(document.createElement('div'));
    scene.className = 'github-city';
    const copy = scene.appendChild(document.createElement('div'));
    copy.setAttribute('data-city-copy', '');
    Object.defineProperty(copy, 'offsetTop', { value: 90 });
    scene.append(parts.root);
    mountCity(parts, options({ motion: off }));
    await settle();
    show();
    parts.range.value = '0';
    parts.range.dispatchEvent(new Event('input'));
    await settle();
    expect(parts.box.style.transform).toMatch(/, 70px\)$/);
  });

  it('gives up on a context that never comes back', async () => {
    const parts = page();
    mountCity(parts, options());
    await settle();
    gl.setLost(true);
    show();
    stageCanvas().dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    await vi.advanceTimersByTimeAsync(6000);
    expect(parts.root.dataset['city']).toBe('none');
  });

  it('draws again when the context comes back after it gave up', async () => {
    const parts = page();
    mountCity(parts, options());
    await settle();
    show();
    gl.setLost(true);
    contextEvent('webglcontextlost');
    await vi.advanceTimersByTimeAsync(6000);
    gl.setLost(false);
    const before = draws();
    contextEvent('webglcontextrestored');
    await settle();
    expect(parts.root.dataset['city']).toBeUndefined();
    expect(draws()).toBeGreaterThan(before);
  });

  it('keeps the moment of the construction for the next start', async () => {
    const state: CityOptions['state'] = {};
    const stop = mountCity(page(), options({ state }));
    await settle();
    show();
    await vi.advanceTimersByTimeAsync(2000);
    stop();
    expect(state.clock).toBeGreaterThan(1000);
  });
});

const figured = () => {
  const parts = page();
  const scope = document.createElement('div');
  scope.className = 'github-city';
  const total = document.createElement('p');
  total.className = 'github-city-total';
  const totalFigure = document.createElement('b');
  totalFigure.textContent = '40';
  total.append(totalFigure);
  const list = document.createElement('dl');
  const listFigure = document.createElement('dd');
  listFigure.textContent = '40';
  list.append(listFigure);
  scope.append(total, list, parts.root);
  document.body.append(scope);
  const counting = () =>
    [totalFigure, listFigure].filter(({ childElementCount }) => childElementCount > 0).length;
  return { parts, scope, counting };
};

const lose = () => {
  gl.setLost(true);
  contextEvent('webglcontextlost');
};

describe('mounted city that stops being able to draw', () => {
  it('reveals the static totals and link when the context stays lost during a drag', async () => {
    const { parts, scope } = figured();
    const host = parts.root.appendChild(document.createElement('div'));
    const layer = overlay({ host, surface: parts.surface, locale: 'en', still: () => false });
    const stop = mountCity(parts, options({ drive: layer.drive }));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    try {
      await settle();
      show();
      await settle();
      const target = stageCanvas();
      target.getBoundingClientRect = () => new DOMRect(0, 0, ON_STAGE.width, ON_STAGE.height);
      const drag = user.pointer([
        { target, keys: '[MouseLeft>]', coords: { clientX: 100, clientY: 100 } },
        { target, coords: { clientX: 150, clientY: 100 } },
      ]);
      await settle();
      await drag;
      expect(scope).toHaveAttribute('data-moving');
      lose();
      await vi.advanceTimersByTimeAsync(6000);
      expect(parts.root).toHaveAttribute('data-city', 'none');
      expect(scope).not.toHaveAttribute('data-moving');
    } finally {
      stop();
      layer.destroy();
    }
  });

  it('asks for no frame while the context is lost', async () => {
    mountCity(page(), options());
    await settle();
    show();
    await settle();
    lose();
    const frames = vi.spyOn(window, 'requestAnimationFrame');
    show();
    await vi.advanceTimersByTimeAsync(4000);
    expect(frames).not.toHaveBeenCalled();
  });

  it('ends on the final totals with no card once it gives up', async () => {
    const { parts, counting } = figured();
    mountCity(parts, options());
    await settle();
    show();
    await settle();
    expect(counting()).toBeGreaterThan(0);
    lose();
    await vi.advanceTimersByTimeAsync(6000);
    expect(counting()).toBe(0);
    expect(parts.layer.hidden).toBe(true);
  });

  it('asks for no frame off the screen', async () => {
    mountCity(page(), options());
    await settle();
    show();
    await settle();
    sight.intersectAll(stageCanvas(), false);
    const before = draws();
    await vi.advanceTimersByTimeAsync(1000);
    expect(draws()).toBe(before);
  });

  it('draws nothing in a hidden tab', async () => {
    mountCity(page(), options());
    await settle();
    show();
    await settle();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    const before = draws();
    await vi.advanceTimersByTimeAsync(1000);
    expect(draws()).toBe(before);
    hidden.mockRestore();
  });

  it('draws one picture and no more with motion off', async () => {
    mountCity(page(), options({ motion: off }));
    await settle();
    show();
    await settle();
    const before = draws();
    expect(before).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(draws()).toBe(before);
  });

  it('keeps the place of the range value when the picture is built again', async () => {
    const parts = page();
    const stop = mountCity(parts, options());
    await settle();
    parts.range.value = '3';
    stop();
    mountCity(parts, options());
    await settle();
    expect(parts.range.value).toBe('3');
  });

  it('lets the range be used once the data is in', async () => {
    const parts = page();
    parts.range.disabled = true;
    mountCity(parts, options());
    await settle();
    expect(parts.range.disabled).toBe(false);
  });
});

const inSight = (ratio: number, pixels = 0) =>
  sight.latest().intersect([
    {
      target: stageCanvas(),
      isIntersecting: ratio > 0,
      intersectionRatio: ratio,
      intersectionRect: { height: pixels } as DOMRectReadOnly,
    },
  ]);

describe('the start of the construction', () => {
  const clockAfter = async (ratios: readonly number[], pixels = 0) => {
    const state: CityOptions['state'] = {};
    const stop = mountCity(page(), options({ state }));
    await settle();
    for (const ratio of ratios) {
      inSight(ratio, pixels);
      await vi.advanceTimersByTimeAsync(1000);
    }
    stop();
    return state.clock ?? 0;
  };

  it('waits for the city to be on the screen, and no longer', async () => {
    expect(await clockAfter([0.1])).toBe(0);
    expect(await clockAfter([0.2])).toBeGreaterThan(800);
    expect(sight.latest().options?.threshold).toContain(0.15);
  });

  it('begins when a very tall picture fills enough of the window', async () => {
    expect(await clockAfter([0.05], window.innerHeight * 0.1)).toBe(0);
    expect(await clockAfter([0.05], window.innerHeight * 0.2)).toBeGreaterThan(800);
  });

  it('goes on, and never starts over, once it has begun', async () => {
    const straight = await clockAfter([0.6]);
    const scrolled = await clockAfter([0.6, 0, 0.1]);
    expect(scrolled).toBeGreaterThan(straight + 800);
  });

  it('keeps the moment it reached when the picture is built again', async () => {
    const state: CityOptions['state'] = { clock: 900 };
    const stop = mountCity(page(), options({ state }));
    await settle();
    inSight(0.1);
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    expect(state.clock).toBeGreaterThan(1700);
  });
});
