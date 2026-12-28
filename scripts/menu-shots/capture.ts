import { fileURLToPath } from 'node:url';
import type { Browser, CDPSession, Locator, Page } from '@playwright/test';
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
import { revealDeferredContent } from '@/tests/e2e/_helpers/snapshot';

const HIDE_RAIN = fileURLToPath(
  new URL('../../tests/e2e/_helpers/hide-decorative-canvas.css', import.meta.url),
);
const UNCOUNTED_ROUTES = [
  '**/api/vitals',
  '**/_vercel/insights/**',
  '**/_vercel/speed-insights/**',
];
const AVIF = { chromaSubsampling: '4:4:4', effort: 7 } as const;
const LOSSLESS_EFFORT = 6;
const WEBP_SIDE_LIMIT = 16_383;
const BEST_QUALITY = 65;
const MIDDLE_QUALITY = 55;
const LOWEST_QUALITY = 45;
const QUALITIES = [BEST_QUALITY, MIDDLE_QUALITY, LOWEST_QUALITY];
const LOSSLESS_ALLOWANCE = 1.15;
const BUDGET_KB = 230;
const BYTES_PER_KB = 1024;
const PICTURE_BUDGET_BYTES = BUDGET_KB * BYTES_PER_KB;
const VIEW_HEIGHT = 900;
const NARROW: Record<ShotSize, number> = { desktop: 1024, phone: 320 };
const WIDE_DESKTOP = 1280;
const WINDOW_WIDTH = 816;
const WINDOW_HEIGHT = 387;
const WINDOW_SHAPE = WINDOW_HEIGHT / WINDOW_WIDTH;
const WHOLE_LIMIT = 1.12;
const STRIP_WIDTH: Record<ShotSize, number> = { desktop: 320, phone: 128 };
const LIT_CHANNEL = 48;
const MIN_LIT_SHARE = 0.005;
const RGBA_CHANNELS = 4;
const GREEN_OFFSET = 1;

type Shot = { asset: string; bytes: Buffer; width: number; height: number };
type Box = { x: number; y: number; width: number; height: number };
export type Capture = {
  shots: Shot[];
  heights: Record<ShotSize, Record<string, number>>;
  frames: Record<string, { section: Box; content: number; clip: Box }>;
};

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

type Camera = { session: CDPSession; blank: Page };
type Frame = { asset: string; clip: Box; width?: number };

async function encode(asset: string, png: Buffer): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(png).metadata();
  const lossless =
    Math.max(width, height) <= WEBP_SIDE_LIMIT
      ? await sharp(png).webp({ lossless: true, effort: LOSSLESS_EFFORT }).toBuffer()
      : undefined;
  for (const quality of QUALITIES) {
    const avif = await sharp(png)
      .avif({ ...AVIF, quality })
      .toBuffer();
    if (
      lossless &&
      lossless.length <= Math.min(PICTURE_BUDGET_BYTES, avif.length * LOSSLESS_ALLOWANCE)
    ) {
      return lossless;
    }
    if (avif.length <= PICTURE_BUDGET_BYTES) return avif;
  }
  throw new Error(`menu shot ${asset} is over ${PICTURE_BUDGET_BYTES} B at every quality`);
}

async function shoot({ session, blank }: Camera, { asset, clip, width }: Frame): Promise<Shot> {
  const { data } = await session.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { ...clip, scale: 1 },
  });
  await assertPainted(blank, asset, data);
  const drawn = Buffer.from(data, 'base64');
  const png = width ? await sharp(drawn).resize({ width, kernel: 'lanczos3' }).toBuffer() : drawn;
  const bytes = await encode(asset, png);
  const drawnSize = await sharp(bytes).metadata();
  return { asset, bytes, width: drawnSize.width ?? 0, height: drawnSize.height ?? 0 };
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

type Target = { section: Locator; asset: string };

async function shootWindow(camera: Camera, { section, asset }: Target) {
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
    height: box.height + 2 * SHOT_MARGIN,
  };
  const shot = await shoot(camera, { asset, clip });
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
  await page.goto(localizedPath(locale, '/'), { waitUntil: 'networkidle' });
  const lang = await page.locator('html').getAttribute('lang');
  if (lang !== SITE_HTML_LANG[locale]) {
    throw new Error(`menu shots ${locale}: the page answered in "${lang}"`);
  }
  await page.addStyleTag({ path: HIDE_RAIN });
  await revealDeferredContent(page);
  return { context, page };
}

async function settleSection(page: Page, id: string) {
  const selector =
    id === HOME_SECTION_ID ? `[id="${id}"], ${MOBILE_HERO_SELECTOR}` : `[id="${id}"]`;
  const section = page.locator(selector).filter({ visible: true }).first();
  await section.scrollIntoViewIfNeeded();
  await section.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await page.waitForLoadState('networkidle');
  const box = await section.evaluate((node) => {
    const { width, height } = node.getBoundingClientRect();
    return { top: node.getBoundingClientRect().top + window.scrollY, width, height };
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

async function plan(view: View, size: ShotSize) {
  const narrow = await measure(view, size, NARROW[size]);
  const wide = size === 'desktop' ? await measure(view, size, WIDE_DESKTOP) : undefined;
  const sheets = new Map<string, { viewport: number; ratio: number; ids: string[] }>();
  for (const { id } of SECTION_REGISTRY) {
    const widened = !fitsWhole(narrow.get(id)) && fitsWhole(wide?.get(id));
    const viewport = widened ? WIDE_DESKTOP : NARROW[size];
    const width = (widened ? wide : narrow)?.get(id)?.width ?? viewport;
    const ratio = SHOT_OUTPUT_WIDTH[size] / (width + 2 * SHOT_MARGIN);
    const key = `${viewport}:${ratio}`;
    const sheet = sheets.get(key) ?? { viewport, ratio, ids: [] };
    sheet.ids.push(id);
    sheets.set(key, sheet);
  }
  return { sheets: [...sheets.values()], heights: wide ?? narrow };
}

async function captureView(view: View, size: ShotSize, blank: Page, result: Capture) {
  const { sheets, heights } = await plan(view, size);
  for (const [id, { height }] of heights) result.heights[size][id] = Math.round(height);
  for (const sheet of sheets) {
    const { context, page } = await openPage(view, size, sheet);
    try {
      const camera = { session: await context.newCDPSession(page), blank };
      for (const id of sheet.ids) {
        const { section, box } = await settleSection(page, id);
        result.shots.push(
          await shoot(camera, {
            asset: shotAsset(view.locale, size, 'strip', id),
            width: STRIP_WIDTH[size],
            clip: {
              x: 0,
              y: box.top,
              width: sheet.viewport,
              height: Math.min(box.height, VIEW_HEIGHT),
            },
          }),
        );
        const asset = shotAsset(view.locale, size, 'window', id);
        const { shot, frame } = await shootWindow(camera, { section, asset });
        result.shots.push(shot);
        result.frames[asset] = frame;
      }
    } finally {
      await context.close();
    }
  }
}

export async function captureShots(browser: Browser, baseUrl: string): Promise<Capture> {
  const result: Capture = { shots: [], heights: { desktop: {}, phone: {} }, frames: {} };
  const blank = await browser.newPage();
  try {
    for (const locale of SITE_LOCALES) {
      for (const size of SHOT_SIZES) {
        await captureView({ browser, baseUrl, locale }, size, blank, result);
      }
    }
  } finally {
    await blank.close();
  }
  return result;
}
