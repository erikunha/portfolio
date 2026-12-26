#!/usr/bin/env tsx
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Browser } from 'playwright';
import { chromium } from 'playwright';

import { profileStack } from '@/content/profile';
import { HEADLINE_TITLE } from '@/content/profile-title';
import {
  BRAND_ICON_CROP,
  BRAND_ICON_PATH,
  BRAND_ICON_VIEWBOX,
} from '@/design-system/components/BrandIcon/brand-icon-path';
import { isMain } from '../lib/is-main';

const BRAND_WIDTH_PX = 240;
const BRAND_HEIGHT_PX = Math.round(
  (BRAND_WIDTH_PX * BRAND_ICON_CROP.height) / BRAND_ICON_CROP.width,
);

const SUBTITLE_BREAK = 4;
const OG_WIDTH_PX = 1200;
const OG_HEIGHT_PX = 630;
const JSON_INDENT = 2;
const LINE_BREAK = '\n';
const FAILURE_EXIT_CODE = 1;

export const OG_IMAGE_PATH = 'public/og.png';
export const OG_RECORD_PATH = 'scripts/codegen/og-image-record.json';

const REPO_ROOT = join(import.meta.dirname, '../..');

export interface OgRecord {
  source: string;
  image: string;
}

const fontBase64 = (file: string): string =>
  readFileSync(join(REPO_ROOT, 'public/fonts', file)).toString('base64');

const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');

export function ogRecord(html: string, image: Buffer): OgRecord {
  return { source: sha256(html), image: sha256(image) };
}

const renderRecord = (record: OgRecord): string =>
  `${JSON.stringify(record, null, JSON_INDENT)}${LINE_BREAK}`;

export function isOgImageStale(html: string = buildOgHtml(), root: string = REPO_ROOT): boolean {
  const image = join(root, OG_IMAGE_PATH);
  const record = join(root, OG_RECORD_PATH);
  if (!existsSync(image) || !existsSync(record)) return true;
  return readFileSync(record, 'utf8') !== renderRecord(ogRecord(html, readFileSync(image)));
}

export function buildOgHtml(): string {
  const mono400 = fontBase64('jetbrains-mono-400.woff2');
  const mono700 = fontBase64('jetbrains-mono-700.woff2');
  const subtitles = [
    profileStack.ai.slice(0, SUBTITLE_BREAK),
    profileStack.ai.slice(SUBTITLE_BREAK),
  ]
    .map((items) => `<div class="subtitle">${items.join(' &bull; ')}</div>`)
    .join('\n    ');
  const tags = profileStack.core.map((item) => `<span class="tag">${item}</span>`).join('\n    ');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
  @font-face {
    font-family: 'JetBrains Mono';
    src: url('data:font/woff2;base64,${mono400}') format('woff2');
    font-weight: 400;
    font-style: normal;
  }
  @font-face {
    font-family: 'JetBrains Mono';
    src: url('data:font/woff2;base64,${mono700}') format('woff2');
    font-weight: 700;
    font-style: normal;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    width: ${OG_WIDTH_PX}px;
    height: ${OG_HEIGHT_PX}px;
    background: #000;
    color: #E6FFE6;
    font-family: 'JetBrains Mono', ui-monospace, monospace;
    overflow: hidden;
    position: relative;
  }
  body::after {
    content: '';
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(
      0deg,
      transparent,
      transparent 3px,
      rgba(0,0,0,0.12) 3px,
      rgba(0,0,0,0.12) 4px
    );
    pointer-events: none;
    z-index: 10;
  }
  .container {
    padding: 52px 80px 56px;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .brand {
    position: absolute;
    top: 56px;
    right: 80px;
    color: #00FF41;
    filter: drop-shadow(0 0 14px rgba(0,255,65,0.5));
  }
  .top { display: flex; flex-direction: column; gap: 8px; }
  .domain {
    font-size: 20px;
    font-weight: 400;
    color: #00FF41;
    letter-spacing: 0.1em;
    opacity: 0.65;
  }
  .name {
    font-size: 120px;
    font-weight: 700;
    color: #00FF41;
    letter-spacing: 0.04em;
    line-height: 1;
    text-shadow:
      0 0 30px rgba(0,255,65,0.5),
      0 0 60px rgba(0,255,65,0.2);
    margin-top: 4px;
  }
  .title {
    font-size: 40px;
    font-weight: 700;
    color: #E6FFE6;
    letter-spacing: 0.04em;
    margin-top: 10px;
    white-space: nowrap;
  }
  .subtitle {
    font-size: 26px;
    font-weight: 400;
    color: #E6FFE6;
    letter-spacing: 0.03em;
    opacity: 0.75;
    margin-top: 6px;
    white-space: nowrap;
  }
  .stack {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
    align-items: center;
  }
  .tag {
    font-size: 26px;
    font-weight: 700;
    color: #00FF41;
    border: 1.5px solid rgba(0,255,65,0.7);
    padding: 8px 20px;
    letter-spacing: 0.06em;
    text-shadow: 0 0 10px rgba(0,255,65,0.3);
  }
</style>
</head>
<body>
<svg class="brand" viewBox="${BRAND_ICON_VIEWBOX}" width="${BRAND_WIDTH_PX}" height="${BRAND_HEIGHT_PX}" fill="currentColor" aria-hidden="true"><path d="${BRAND_ICON_PATH}"/></svg>
<div class="container">
  <div class="top">
    <div class="domain">erikunha.dev</div>
    <div class="name">ERIK CUNHA</div>
    <div class="title">${HEADLINE_TITLE}</div>
    ${subtitles}
  </div>
  <div class="stack">
    ${tags}
  </div>
</div>
</body>
</html>`;
}

async function main() {
  const html = buildOgHtml();
  if (!isOgImageStale(html)) {
    console.log(`${OG_IMAGE_PATH} is current`);
    return;
  }
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.setViewportSize({ width: OG_WIDTH_PX, height: OG_HEIGHT_PX });
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    const buffer = await page.screenshot({ type: 'png', fullPage: false });
    if (!buffer || buffer.length === 0) {
      throw new Error('Screenshot returned empty buffer');
    }
    writeFileSync(join(REPO_ROOT, OG_IMAGE_PATH), buffer);
    writeFileSync(join(REPO_ROOT, OG_RECORD_PATH), renderRecord(ogRecord(html, buffer)));
    console.log(`OG image saved to ${OG_IMAGE_PATH} (${buffer.length} bytes)`);
  } finally {
    await browser?.close();
  }
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(FAILURE_EXIT_CODE);
  });
}
