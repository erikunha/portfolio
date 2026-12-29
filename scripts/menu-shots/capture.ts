import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { Browser, Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { SECTION_REGISTRY } from '@/content/section-registry';
import {
  SHOT_MARGIN,
  SHOT_OUTPUT_WIDTH,
  SHOT_SIZES,
  type ShotSize,
  shotAsset,
} from '@/content/section-shot';
import { SITE_HTML_LANG, SITE_LOCALES, type SiteLocale } from '@/content/site-locale';
import { localizedPath } from '@/content/site-locale-core';
import { HOME_SECTION_ID, MOBILE_HERO_SELECTOR } from '@/lib/dom/section-spy';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { revealDeferredContent } from '@/tests/e2e/_helpers/snapshot';

const HIDE_RAIN = fileURLToPath(
  new URL('../../tests/e2e/_helpers/hide-decorative-canvas.css', import.meta.url),
);
const UNCOUNTED_ROUTES = [
  '**/api/vitals',
  '**/_vercel/insights/**',
  '**/_vercel/speed-insights/**',
];
const FINAL_EFFORT = 5;
const DRAFT_EFFORT = 3;
const FINAL_SHARE_OF_DRAFT = 0.92;
const LEAST_SHARE_OF_DRAFT = 0.88;
export const AVIF = { chromaSubsampling: '4:4:4', effort: FINAL_EFFORT } as const;
const LOSSLESS_EFFORT = 6;
const PICTURE_SIDE_LIMIT = 16_383;
const BEST_QUALITY = 65;
const MIDDLE_QUALITY = 55;
const DENSE_TEXT_QUALITY = 45;
export const LOWEST_QUALITY = 40;
const QUALITIES = [BEST_QUALITY, MIDDLE_QUALITY, DENSE_TEXT_QUALITY, LOWEST_QUALITY];
const LONGEST_SLIDE_SECONDS = 40;
const SLIDE_PX_PER_SECOND = 45;
const LOSSLESS_ALLOWANCE = 1.15;
const BUDGET_KB = 290;
const BYTES_PER_KB = 1024;
const PICTURE_BUDGET_BYTES = BUDGET_KB * BYTES_PER_KB;
const VIEW_HEIGHT = 900;
const UNAVAILABLE = '[data-unavailable], .measured-error';
const UNAVAILABLE_RETRIES = 3;
const UNAVAILABLE_PAUSE_MS = 65_000;
const NARROW: Record<ShotSize, number> = { desktop: 1024, phone: 320 };
const WIDE_DESKTOP = 1280;
const WINDOW_WIDTH = 816;
const WINDOW_HEIGHT = 387;
const WINDOW_SHAPE = WINDOW_HEIGHT / WINDOW_WIDTH;
const WHOLE_LIMIT = 1.12;
const PHONE_WINDOW = { width: 396, height: 227 };
const SLIDING_WINDOW: Record<ShotSize, { width: number; height: number }> = {
  desktop: { width: WINDOW_WIDTH, height: WINDOW_HEIGHT },
  phone: PHONE_WINDOW,
};
const STRIP_WIDTH: Record<ShotSize, number> = { desktop: 320, phone: 128 };
const LIT_CHANNEL = 48;
const MIN_LIT_SHARE = 0.005;
const RGBA_CHANNELS = 4;
const GREEN_OFFSET = 1;

export type Encoded = { bytes: Buffer; quality: number | 'lossless' };
type Shot = Encoded & { asset: string; width: number; height: number };
type Span = { top: number; bottom: number };
type Box = { x: number; y: number; width: number; height: number };
export type Capture = {
  shots: Shot[];
  heights: Record<ShotSize, Record<string, number>>;
  frames: Record<string, { section: Box; content: number; clip: Box }>;
  leftOut: string[];
};
type Retries = { retries: number };
type Subject = { unavailable: () => Promise<boolean>; retry: () => Promise<unknown> };
type Patience = Retries & { pause: () => Promise<unknown> };

async function assertPainted(page: Page, asset: string, data: string) {
  const picture = await page.evaluate(
    async ({ encoded, channel, stride, green }) => {
      const blob = await (await fetch(`data:image/png;base64,${encoded}`)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) return { width: 0, height: 0, lit: 0 };
      context.drawImage(bitmap, 0, 0);
      const { data: pixels } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let lit = 0;
      for (let i = green; i < pixels.length; i += stride) {
        if ((pixels[i] ?? 0) > channel) lit += 1;
      }
      return { width: bitmap.width, height: bitmap.height, lit: lit / (pixels.length / stride) };
    },
    { encoded: data, channel: LIT_CHANNEL, stride: RGBA_CHANNELS, green: GREEN_OFFSET },
  );
  if (picture.lit < MIN_LIT_SHARE) throw new Error(`menu shot ${asset} is blank`);
  return picture;
}

type Camera = { page: Page; blank: Page };
type Frame = { asset: string; clip: Box; width?: number };

type AvifAt = (options: { quality: number; effort: number }) => Promise<Buffer>;

export async function chooseEncoding(
  lossless: Buffer | undefined,
  avifAt: AvifAt,
): Promise<Encoded | undefined> {
  for (const quality of QUALITIES) {
    const draft = await avifAt({ quality, effort: DRAFT_EFFORT });
    const expected = draft.length * FINAL_SHARE_OF_DRAFT;
    const limit = Math.min(PICTURE_BUDGET_BYTES, expected * LOSSLESS_ALLOWANCE);
    if (lossless && lossless.length <= limit) return { bytes: lossless, quality: 'lossless' };
    if (draft.length * LEAST_SHARE_OF_DRAFT > PICTURE_BUDGET_BYTES) continue;
    const bytes = await avifAt({ quality, effort: FINAL_EFFORT });
    if (bytes.length <= PICTURE_BUDGET_BYTES) return { bytes, quality };
  }
  return undefined;
}

export function completeEnd(limit: number, blocks: Span[], lines: Span[]): number {
  const cuts = (end: number) => lines.some(({ top, bottom }) => top < end && bottom > end + 1);
  const ends = blocks.map(({ bottom }) => bottom).filter((end) => end <= limit && !cuts(end));
  return ends.length > 0 ? Math.max(...ends) : limit;
}

async function encode(asset: string, png: Buffer): Promise<Encoded> {
  const { width = 0, height = 0 } = await sharp(png).metadata();
  const lossless =
    Math.max(width, height) <= PICTURE_SIDE_LIMIT
      ? await sharp(png).webp({ lossless: true, effort: LOSSLESS_EFFORT }).toBuffer()
      : undefined;
  const chosen = await chooseEncoding(lossless, (options) =>
    sharp(png)
      .avif({ ...AVIF, ...options })
      .toBuffer(),
  );
  if (chosen) return chosen;
  throw new Error(
    `menu shot ${asset}: ${width}x${height} is over ${PICTURE_BUDGET_BYTES} B at quality ${LOWEST_QUALITY}`,
  );
}

async function shoot({ page, blank }: Camera, { asset, clip, width }: Frame): Promise<Shot> {
  const drawn = await page.screenshot({ fullPage: true, clip });
  const data = drawn.toString('base64');
  await assertPainted(blank, asset, data);
  const png = width ? await sharp(drawn).resize({ width, kernel: 'lanczos3' }).toBuffer() : drawn;
  const { bytes, quality } = await encode(asset, png);
  const drawnSize = await sharp(bytes).metadata();
  return { asset, bytes, quality, width: drawnSize.width ?? 0, height: drawnSize.height ?? 0 };
}

function showOnly(node: Element) {
  const hidden: [HTMLElement, string][] = [];
  for (let at = node; at.parentElement; at = at.parentElement) {
    for (const sibling of at.parentElement.children) {
      if (sibling === at || !(sibling instanceof HTMLElement)) continue;
      hidden.push([sibling, sibling.style.visibility]);
      sibling.style.visibility = 'hidden';
    }
  }
  return () => {
    for (const [element, visibility] of hidden) element.style.visibility = visibility;
  };
}

function spans(node: Element) {
  const origin = node.getBoundingClientRect().top;
  const inside = [...node.querySelectorAll('*')];
  const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const lines: DOMRect[] = [];
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    if (!/[\p{L}\p{N}]/u.test(text.textContent ?? '')) continue;
    range.selectNodeContents(text);
    lines.push(...range.getClientRects());
  }
  const solid = inside.filter((part) => part.matches('img, svg, canvas, input, textarea, button'));
  const [blocks = [], rows = []] = [
    inside
      .filter((part) => getComputedStyle(part).display !== 'inline')
      .map((part) => part.getBoundingClientRect()),
    [...lines, ...solid.map((part) => part.getBoundingClientRect())],
  ].map((rects) =>
    rects.map(({ top, bottom }) => ({ top: top - origin, bottom: bottom - origin })),
  );
  return { blocks, lines: rows };
}

function longestPicture(size: ShotSize, sectionWidth: number) {
  const shown = SLIDING_WINDOW[size];
  const travel = LONGEST_SLIDE_SECONDS * SLIDE_PX_PER_SECOND;
  return ((travel + shown.height) * (sectionWidth + 2 * SHOT_MARGIN)) / shown.width;
}

function endSection(node: Element, height: number) {
  const { style } = node as HTMLElement;
  const before = style.cssText;
  style.maxHeight = `${height}px`;
  style.overflow = 'hidden';
  return () => {
    style.cssText = before;
  };
}

async function framedHeight(section: Locator, size: ShotSize, box: Box) {
  const full = box.height + 2 * SHOT_MARGIN;
  const limit = longestPicture(size, box.width);
  if (full <= limit) return full;
  const { blocks, lines } = await section.evaluate(spans);
  return SHOT_MARGIN + completeEnd(limit - SHOT_MARGIN, blocks, lines);
}

type Target = { section: Locator; asset: string; size: ShotSize };

async function shootWindow(camera: Camera, { section, asset, size }: Target) {
  const restore = await section.evaluateHandle(showOnly);
  const { content, ...box } = await section.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return {
      x: left + window.scrollX,
      y: top + window.scrollY,
      width,
      height,
      content: node.scrollWidth,
    };
  });
  const clip = {
    x: box.x - SHOT_MARGIN,
    y: box.y - SHOT_MARGIN,
    width: box.width + 2 * SHOT_MARGIN,
    height: await framedHeight(section, size, box),
  };
  const shorten = clip.height < box.height + 2 * SHOT_MARGIN;
  const lengthen = shorten
    ? await section.evaluateHandle(endSection, clip.height - SHOT_MARGIN)
    : undefined;
  const shot = await shoot(camera, { asset, clip });
  await lengthen?.evaluate((show) => show());
  await restore.evaluate((show) => show());
  return { shot, frame: { section: box, content, clip } };
}

type View = { browser: Browser; baseUrl: string; locale: SiteLocale };

async function openPage(
  { browser, baseUrl, locale }: View,
  size: ShotSize,
  { viewport, ratio }: { viewport: number; ratio: number },
) {
  const context = await browser.newContext({
    baseURL: baseUrl,
    viewport: { width: viewport, height: VIEW_HEIGHT },
    deviceScaleFactor: ratio,
    isMobile: size === 'phone',
    hasTouch: size === 'phone',
  });
  for (const route of UNCOUNTED_ROUTES) await context.route(route, (r) => r.abort());
  await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    MOTION_STORAGE_KEY,
    MOTION_CHOICE.off,
  ] as const);
  const page = await context.newPage();
  await loadPage(page, locale);
  return { context, page };
}

async function loadPage(page: Page, locale: SiteLocale) {
  await page.goto(localizedPath(locale, '/'), { waitUntil: 'networkidle' });
  const lang = await page.locator('html').getAttribute('lang');
  if (lang !== SITE_HTML_LANG[locale]) {
    throw new Error(`menu shots ${locale}: the page answered in "${lang}"`);
  }
  await page.addStyleTag({ path: HIDE_RAIN });
  await revealDeferredContent(page);
}

export async function photographWhenAvailable<Taken>(
  { unavailable, retry }: Subject,
  budget: Retries,
  take: () => Promise<Taken>,
): Promise<Taken | undefined> {
  let missing = await unavailable();
  while (missing && budget.retries > 0) {
    budget.retries -= 1;
    await retry();
    missing = await unavailable();
  }
  return missing ? undefined : take();
}

async function settleSection(page: Page, id: string) {
  const selector =
    id === HOME_SECTION_ID ? `[id="${id}"], ${MOBILE_HERO_SELECTOR}` : `[id="${id}"]`;
  const section = page.locator(selector).filter({ visible: true }).first();
  await scrollToCenter(section);
  await section.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await page.waitForLoadState('networkidle');
  const box = await section.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return { left: left + window.scrollX, top: top + window.scrollY, width, height };
  });
  return { section, box };
}

async function measure(view: View, size: ShotSize, viewport: number) {
  const { context, page } = await openPage(view, size, { viewport, ratio: 1 });
  const boxes = new Map<string, { width: number; height: number }>();
  try {
    for (const { id } of SECTION_REGISTRY) boxes.set(id, (await settleSection(page, id)).box);
  } finally {
    await context.close();
  }
  return boxes;
}

const fitsWhole = (box: { width: number; height: number } | undefined) =>
  !!box &&
  box.height + 2 * SHOT_MARGIN <= (box.width + 2 * SHOT_MARGIN) * WINDOW_SHAPE * WHOLE_LIMIT;

export function shotRatio(size: ShotSize, sectionWidth: number, sectionHeight = 0): number {
  const across = sectionWidth + 2 * SHOT_MARGIN;
  const tallest = sectionHeight + 2 * SHOT_MARGIN;
  const widest = Math.floor((PICTURE_SIDE_LIMIT * across) / tallest);
  return Math.min(SHOT_OUTPUT_WIDTH[size], widest) / across;
}

export async function captureSection(blank: Page, target: Target) {
  return shootWindow({ page: target.section.page(), blank }, target);
}

async function plan(view: View, size: ShotSize) {
  const narrow = await measure(view, size, NARROW[size]);
  const wide = size === 'desktop' ? await measure(view, size, WIDE_DESKTOP) : undefined;
  const sheets = new Map<string, { viewport: number; ratio: number; ids: string[] }>();
  for (const { id } of SECTION_REGISTRY) {
    const widened = !fitsWhole(narrow.get(id)) && fitsWhole(wide?.get(id));
    const viewport = widened ? WIDE_DESKTOP : NARROW[size];
    const box = (widened ? wide : narrow)?.get(id);
    const width = box?.width ?? viewport;
    const ratio = shotRatio(size, width, box && Math.min(box.height, longestPicture(size, width)));
    const key = `${viewport}:${ratio}`;
    const sheet = sheets.get(key) ?? { viewport, ratio, ids: [] };
    sheet.ids.push(id);
    sheets.set(key, sheet);
  }
  return { sheets: [...sheets.values()], heights: wide ?? narrow };
}

type Run = { blank: Page; result: Capture; patience: Patience; sections: readonly string[] };
type Options = {
  locales?: readonly SiteLocale[];
  pause?: Patience['pause'];
  sections?: readonly string[];
};
type Visit = { page: Page; view: View; size: ShotSize; id: string };

async function photograph(
  { page, view, size, id }: Visit,
  { section, box }: Awaited<ReturnType<typeof settleSection>>,
  blank: Page,
) {
  const strip = await shoot(
    { page, blank },
    {
      asset: shotAsset(view.locale, size, 'strip', id),
      width: STRIP_WIDTH[size],
      clip: {
        x: box.left,
        y: box.top,
        width: box.width,
        height: Math.min(box.height, VIEW_HEIGHT),
      },
    },
  );
  const asset = shotAsset(view.locale, size, 'window', id);
  const framed = await captureSection(blank, { section, asset, size });
  return { strip, ...framed };
}

async function visitSection(visit: Visit, { blank, result, patience }: Run) {
  const { page, view, size, id } = visit;
  let settled = await settleSection(page, id);
  const taken = await photographWhenAvailable(
    {
      unavailable: async () => (await settled.section.locator(UNAVAILABLE).count()) > 0,
      retry: async () => {
        await patience.pause();
        await loadPage(page, view.locale);
        settled = await settleSection(page, id);
      },
    },
    patience,
    () => photograph(visit, settled, blank),
  );
  const asset = shotAsset(view.locale, size, 'window', id);
  if (!taken) {
    result.leftOut.push(asset);
    return;
  }
  result.shots.push(taken.strip, taken.shot);
  result.frames[asset] = taken.frame;
}

async function captureView(view: View, size: ShotSize, run: Run) {
  const { sheets, heights } = await plan(view, size);
  for (const [id, { height }] of heights) run.result.heights[size][id] = Math.round(height);
  for (const sheet of sheets) {
    const { context, page } = await openPage(view, size, sheet);
    try {
      for (const id of sheet.ids.filter((one) => run.sections.includes(one))) {
        await visitSection({ page, view, size, id }, run);
      }
    } finally {
      await context.close();
    }
  }
}

export async function captureShots(
  browser: Browser,
  baseUrl: string,
  {
    locales = SITE_LOCALES,
    pause = () => sleep(UNAVAILABLE_PAUSE_MS),
    sections = SECTION_REGISTRY.map(({ id }) => id),
  }: Options = {},
): Promise<Capture> {
  const result: Capture = {
    shots: [],
    heights: { desktop: {}, phone: {} },
    frames: {},
    leftOut: [],
  };
  const patience = { retries: UNAVAILABLE_RETRIES, pause };
  const blank = await browser.newPage();
  try {
    for (const locale of locales) {
      for (const size of SHOT_SIZES) {
        const run = { blank, result, patience, sections };
        await captureView({ browser, baseUrl, locale }, size, run);
      }
    }
  } finally {
    await blank.close();
  }
  return result;
}
