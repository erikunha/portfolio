import { afterEach, describe, expect, it, vi } from 'vitest';
import { githubCityCanvas } from '@/content/github-city-canvas';
import { SITE_LOCALE } from '@/content/site-locale';
import { pulls } from '@/tests/support/city-pulls';
import { camera } from './camera';
import { type CardParts, type Clash, card } from './card';
import { type Building, layout } from './layout';

const STAGE = { width: 800, height: 420 };
const BOX = { width: 300, height: 100 };
const WORDS = {
  open: 'open',
  soFar: ' so far',
  file: ' file',
  files: ' files',
  line: ' line',
  lines: ' lines',
};
const [base] = layout(pulls(1), false).done;

type Scene = {
  x: number;
  roofAt: number;
  reservedTop?: number;
  clash?: Clash;
  title?: null;
  width?: number;
  from?: { x: number; y: number };
  words?: typeof WORDS;
  locale?: string;
  diff?: { files: number; size: number };
};

function show({ announce = false, ...scene }: Scene & { announce?: boolean }) {
  const { x, roofAt, title, width = STAGE.width, from = { x: 0, y: 0 } } = scene;
  const { words = WORDS, locale = 'en-US', diff } = scene;
  if (!base) throw new Error('no building');
  const building: Building = {
    ...base,
    x,
    z: 0,
    floors: 10,
    pull: { ...base.pull, ...diff, title: title === null ? null : base.pull.title },
  };
  const make = (tag: string) => document.createElement(tag);
  const parts: CardParts = {
    layer: make('div'),
    line: make('i'),
    box: make('div'),
    head: make('div'),
    title: make('div'),
    foot: make('div'),
    said: make('output'),
    range: make('input'),
  };
  parts.title.lang = 'en';
  vi.spyOn(parts.layer, 'getBoundingClientRect').mockReturnValue(new DOMRect(from.x, from.y));
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(BOX.height);
  const lens = {
    focal: 1000,
    distance: 1000,
    targetY: 0,
    centreX: width / 2,
    centreY: roofAt + 102,
  };
  const paint = card({
    parts,
    words,
    locale,
    until: '2026-12-26',
    lens,
    width,
    height: STAGE.height,
    narrow: false,
    from: { left: 0, top: scene.reservedTop ?? 0 },
    clash: scene.clash,
  });
  paint(building, 1, camera(), announce);
  const [left = 0, top = 0] = (parts.box.style.transform.match(/-?[\d.]+/g) ?? []).map(Number);
  return { parts, left, top, anchorX: width / 2 + x };
}

const seen = (width: number, height: number, header = 0) => {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(width);
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
  document.documentElement.style.scrollPaddingTop = header ? `${header}px` : '';
};

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.style.scrollPaddingTop = '';
});

describe('city card against the window', () => {
  it('stays 16px inside the right edge of a window narrower than the picture', () => {
    seen(760, 900);
    const { left } = show({ x: 380, roofAt: 300 });
    expect(left + BOX.width).toBeLessThanOrEqual(760 - 16);
  });

  it('keeps the full 16px when the picture starts between two pixels', () => {
    seen(760, 900);
    const { left } = show({ x: 380, roofAt: 300, from: { x: -5.5, y: 0 } });
    expect(left - 5.5 + BOX.width).toBeLessThanOrEqual(760 - 16);
  });

  it('stays 16px inside the left edge of the window', () => {
    seen(800, 900);
    const { left } = show({ x: -398, roofAt: 60, from: { x: -6, y: 0 } });
    expect(left - 6).toBeGreaterThanOrEqual(16);
  });

  it('stays below the header when the picture runs under it', () => {
    seen(800, 900, 57);
    const { top } = show({ x: 0, roofAt: 60, from: { x: 0, y: -40 } });
    expect(top - 40).toBeGreaterThanOrEqual(57 + 4);
  });

  it('stays 16px above the bottom of the window', () => {
    seen(800, 300);
    const { top } = show({ x: 0, roofAt: 400 });
    expect(top + BOX.height).toBeLessThanOrEqual(300 - 16);
  });

  it('stays between the header and the text while the page scrolls', () => {
    seen(800, 900, 57);
    const { parts, top } = show({ x: 0, roofAt: 300, from: { x: 0, y: -200 } });
    expect(top - 200).toBeGreaterThanOrEqual(57 + 4);
    expect(top + BOX.height).toBeLessThanOrEqual(STAGE.height);
    expect(parts.box.style.opacity).toBe('1');
  });

  it('is put away when the header leaves no room for it above the text', () => {
    seen(800, 900, 57);
    const { parts } = show({ x: 0, roofAt: 300, from: { x: 0, y: -300 } });
    expect(parts.box.style.opacity).toBe('0');
  });

  it('is put away once the city has scrolled under the header', () => {
    seen(800, 900, 57);
    const { parts } = show({ x: 0, roofAt: 300, from: { x: 0, y: -600 } });
    expect(parts.box.style.opacity).toBe('0');
    expect(parts.line.style.opacity).toBe('0');
  });
});

describe('city card', () => {
  it('keeps the roof clear when the heading leaves too little room above the dock', () => {
    seen(390, 250);
    const roofAt = 240;
    const { top } = show({ x: 0, roofAt, width: 390, reservedTop: 165, clash: () => 0 });
    expect(top + BOX.height).toBeLessThan(roofAt);
    expect(top + BOX.height).toBeLessThanOrEqual(250 - 16);
  });

  it('prefers the roof to a nearby label when the card must overlap one', () => {
    seen(800, 600);
    const roofAt = 200;
    const { left, top, anchorX } = show({
      x: 0,
      roofAt,
      clash: (box) =>
        Number(box.left > 400 || box.right < 400 || box.top > roofAt || box.bottom < roofAt),
    });
    expect(
      left >= anchorX || left + BOX.width <= anchorX || top >= roofAt || top + BOX.height <= roofAt,
    ).toBe(true);
  });

  it('stands over the roof when there is room', () => {
    const { top } = show({ x: 0, roofAt: 300 });
    expect(top + BOX.height).toBeLessThan(300);
  });

  it.each([-300, 0, 80, 300])('stands beside a building too tall to stand over, at %i', (x) => {
    const { left, anchorX } = show({ x, roofAt: 60 });
    expect(left > anchorX || left + BOX.width < anchorX).toBe(true);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + BOX.width).toBeLessThanOrEqual(STAGE.width);
  });

  it('stays over a building it cannot stand beside while it fits above the roof', () => {
    const { top } = show({ x: 0, roofAt: 120, width: 247 });
    expect(top + BOX.height).toBeLessThan(120);
    expect(top).toBeGreaterThanOrEqual(0);
  });

  it('stands under the roof on a stage too narrow to stand beside', () => {
    const { top } = show({ x: 0, roofAt: 60, width: 247 });
    expect(top).toBeGreaterThan(60);
  });

  it('shows no placeholder for a withheld title and still tells what the pull request did', () => {
    const { parts } = show({ x: 0, roofAt: 300, title: null });
    expect(parts.title.textContent).toBe('');
    expect(parts.title.hidden).toBe(true);
    expect(parts.foot.textContent).toBe('4 files · 100 lines');
    expect(parts.foot.hidden).toBe(false);
  });
});

describe('the size of a pull request on its card', () => {
  it.each([
    ['en', 'en-US', { files: 100, size: 2300 }, '100 files · 2,300 lines'],
    ['en', 'en-US', { files: 1, size: 1 }, '1 file · 1 line'],
    ['en', 'en-US', { files: 0, size: 0 }, '0 files · 0 lines'],
    ['pt', 'pt-BR', { files: 100, size: 2300 }, '100 arquivos · 2.300 linhas'],
    ['pt', 'pt-BR', { files: 1, size: 1 }, '1 arquivo · 1 linha'],
  ] as const)('says it in %s', (language, locale, diff, told) => {
    const words = githubCityCanvas[language === 'pt' ? SITE_LOCALE.pt : SITE_LOCALE.en];
    const { parts } = show({ x: 0, roofAt: 300, words, locale, diff, announce: true });
    expect(parts.foot.textContent).toBe(told);
    expect(parts.said.textContent).toContain(told);
  });
});

describe('the card as it is read out', () => {
  it('names the title in English inside the announcement', () => {
    const { parts } = show({ x: 0, roofAt: 300, announce: true });
    const named = parts.said.firstElementChild;
    expect(named?.getAttribute('lang')).toBe('en');
    expect(named?.textContent).toBe(parts.title.textContent);
    expect(parts.said.textContent).toBe(
      [parts.head, parts.title, parts.foot].map((part) => part.textContent).join('. '),
    );
  });
});
