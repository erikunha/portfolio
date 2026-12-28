import type { Browser } from '@playwright/test';
import sharp from 'sharp';
import { SHOT_MARGIN } from '@/content/section-shot';
import { AVIF, captureSection, LOWEST_QUALITY, shotRatio } from '@/scripts/menu-shots/capture';
import { WIDTH } from './geometry';

const BLOCK_WIDTH = 992;
const VIEWPORT = { width: WIDTH.LAPTOP, height: 900 };
const LINES = 24;
const POOR_QUALITY = 30;
const PEAK = 255;
const DECIBELS = 10;

const BLOCK = `<style>body{margin:0;background:#000;color:#e6ffe6;font:14px/1.6 monospace}section{width:${BLOCK_WIDTH}px;margin:${SHOT_MARGIN}px}b{color:#00ff41}</style><section>${Array.from(
  { length: LINES },
  (_, line) =>
    `<div><b>${line}</b> Built the cash platform behind 40M transactions a year; LCP 2,544 to 1,308 ms.</div>`,
).join('')}</section>`;

async function pixels(image: Buffer, width: number, height: number) {
  return sharp(image).resize({ width, height, fit: 'fill' }).removeAlpha().raw().toBuffer();
}

async function decibels(image: Buffer, reference: Buffer) {
  const { width = 0, height = 0 } = await sharp(reference).metadata();
  const [seen, truth] = await Promise.all([
    pixels(image, width, height),
    pixels(reference, width, height),
  ]);
  let error = 0;
  for (const [index, value] of truth.entries()) error += (value - (seen[index] ?? 0)) ** 2;
  return DECIBELS * Math.log10((PEAK * PEAK * truth.length) / error);
}

async function render(browser: Browser, ratio: number) {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: ratio });
  const page = await context.newPage();
  await page.setContent(BLOCK);
  return { context, page, section: page.locator('section') };
}

export async function sharpness(browser: Browser) {
  const blank = await browser.newPage();
  const sharpRun = await render(browser, shotRatio('desktop', BLOCK_WIDTH));
  const softRun = await render(browser, 1);
  try {
    const reference = await sharpRun.page.screenshot({
      clip: {
        x: 0,
        y: 0,
        width: BLOCK_WIDTH + 2 * SHOT_MARGIN,
        height: ((await sharpRun.section.boundingBox())?.height ?? 0) + 2 * SHOT_MARGIN,
      },
    });
    const { shot: published } = await captureSection(blank, {
      section: sharpRun.section,
      asset: 'published',
      size: 'desktop',
    });
    const { shot: oneToOne } = await captureSection(blank, {
      section: softRun.section,
      asset: 'one-to-one',
      size: 'desktop',
    });
    const encoded = (quality: number) =>
      sharp(reference)
        .avif({ ...AVIF, quality })
        .toBuffer();
    return {
      published: await decibels(published.bytes, reference),
      upscaled: await decibels(oneToOne.bytes, reference),
      lowest: await decibels(await encoded(LOWEST_QUALITY), reference),
      poor: await decibels(await encoded(POOR_QUALITY), reference),
    };
  } finally {
    await Promise.all([sharpRun.context.close(), softRun.context.close(), blank.close()]);
  }
}
