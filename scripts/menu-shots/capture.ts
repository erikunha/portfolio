import { fileURLToPath } from 'node:url';
import type { Browser, CDPSession, Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { SECTION_REGISTRY } from '@/content/section-registry';
import {
  SHOT_MARGIN,
  SHOT_OUTPUT_WIDTH,
  SHOT_SIZES,
  SHOT_VIEWPORT,
  type ShotSize,
  shotAsset,
  shotFrame,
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
const PIXEL_RATIO = 2;
const ENCODING = { quality: 55, chromaSubsampling: '4:4:4', effort: 4 } as const;
const STRIP_SCALE: Record<ShotSize, number> = { desktop: 0.25, phone: 0.4 };
const LIT_CHANNEL = 48;
const MIN_LIT_SHARE = 0.005;
const RGBA_CHANNELS = 4;
const GREEN_OFFSET = 1;

type Shot = { asset: string; bytes: Buffer; width: number; height: number };
type Box = { x: number; y: number; width: number; height: number };
export type Capture = {
  shots: Shot[];
  heights: Record<ShotSize, Record<string, number>>;
  frames: Record<string, { section: Box; content: number; clip: Box; long: boolean }>;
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
type Frame = {
  asset: string;
  width: number;
  clip: { x: number; y: number; width: number; height: number };
};

async function shoot({ session, blank }: Camera, { asset, width, clip }: Frame): Promise<Shot> {
  const { data } = await session.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { ...clip, scale: 1 },
  });
  await assertPainted(blank, asset, data);
  const { data: bytes, info } = await sharp(Buffer.from(data, 'base64'))
    .resize({ width: Math.round(width), kernel: 'lanczos3' })
    .avif(ENCODING)
    .toBuffer({ resolveWithObject: true });
  return { asset, bytes, width: info.width, height: info.height };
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

function fadeOut({ top, height }: { top: number; height: number }) {
  const veil = document.body.appendChild(document.createElement('div'));
  veil.style.cssText = `position:absolute;left:0;right:0;top:${top}px;height:${2 * height}px;z-index:2147483647;background:linear-gradient(transparent,#000 ${height}px)`;
  return () => veil.remove();
}

type Target = { section: Locator; size: ShotSize; id: string; asset: string };

async function shootWindow(camera: Camera, { section, size, id, asset }: Target) {
  const restore = await section.evaluateHandle(showOnly);
  const box = await section.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    const content = node.scrollWidth;
    return { x: left + window.scrollX, y: top + window.scrollY, width, height, content };
  });
  const { content, ...sectionBox } = box;
  const frame = shotFrame(size, id, sectionBox);
  const clip = {
    x: box.x - SHOT_MARGIN,
    y: box.y - SHOT_MARGIN,
    width: frame.width,
    height: frame.height,
  };
  const unveil = frame.truncated
    ? await section.page().evaluateHandle(fadeOut, {
        top: clip.y + frame.height - 2 * frame.fade,
        height: frame.fade,
      })
    : undefined;
  const shot = await shoot(camera, { asset, width: SHOT_OUTPUT_WIDTH[size], clip });
  await unveil?.evaluate((remove) => remove());
  await restore.evaluate((show) => show());
  return { shot, frame: { section: sectionBox, content, clip, long: frame.long } };
}

type View = {
  browser: Browser;
  blank: Page;
  baseUrl: string;
  locale: SiteLocale;
  size: ShotSize;
  result: Capture;
};

async function captureView({ browser, blank, baseUrl, locale, size, result }: View) {
  const viewport = SHOT_VIEWPORT[size];
  const context = await browser.newContext({
    baseURL: baseUrl,
    viewport,
    deviceScaleFactor: PIXEL_RATIO,
    isMobile: size === 'phone',
    hasTouch: size === 'phone',
  });
  try {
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
    const camera = { session: await context.newCDPSession(page), blank };
    for (const { id } of SECTION_REGISTRY) {
      const selector =
        id === HOME_SECTION_ID ? `[id="${id}"], ${MOBILE_HERO_SELECTOR}` : `[id="${id}"]`;
      const section = page.locator(selector).filter({ visible: true }).first();
      await section.scrollIntoViewIfNeeded();
      await section.evaluate((node) => node.scrollIntoView({ block: 'start' }));
      await page.waitForLoadState('networkidle');
      const box = await section.evaluate((node) => ({
        top: node.getBoundingClientRect().top + window.scrollY,
        height: node.getBoundingClientRect().height,
      }));
      result.heights[size][id] = Math.round(box.height);
      result.shots.push(
        await shoot(camera, {
          asset: shotAsset(locale, size, 'strip', id),
          width: viewport.width * STRIP_SCALE[size],
          clip: {
            x: 0,
            y: box.top,
            width: viewport.width,
            height: Math.min(box.height, viewport.height),
          },
        }),
      );
      const asset = shotAsset(locale, size, 'window', id);
      const { shot, frame } = await shootWindow(camera, { section, size, id, asset });
      result.shots.push(shot);
      result.frames[asset] = frame;
    }
  } finally {
    await context.close();
  }
}

export async function captureShots(browser: Browser, baseUrl: string): Promise<Capture> {
  const result: Capture = { shots: [], heights: { desktop: {}, phone: {} }, frames: {} };
  const blank = await browser.newPage();
  try {
    for (const locale of SITE_LOCALES) {
      for (const size of SHOT_SIZES) {
        await captureView({ browser, blank, baseUrl, locale, size, result });
      }
    }
  } finally {
    await blank.close();
  }
  return result;
}
