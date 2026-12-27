import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { captureShots } from './capture';

const BASE_ARGUMENT = 2;
const OUT_ARGUMENT = 3;
const COMMIT_ARGUMENT = 4;
const BYTES_PER_KB = 1024;

const baseUrl = process.argv[BASE_ARGUMENT];
const directory = process.argv[OUT_ARGUMENT];
const commit = process.argv[COMMIT_ARGUMENT] ?? 'local';
if (!baseUrl || !directory) {
  throw new Error('usage: tsx scripts/menu-shots/run.ts <base url> <directory> [commit]');
}

const browser = await chromium.launch();
try {
  const { shots, heights } = await captureShots(browser, baseUrl);
  await mkdir(directory, { recursive: true });
  for (const { asset, bytes, width, height } of shots) {
    await writeFile(join(directory, asset), bytes);
    console.log(`${asset} ${width}x${height} ${(bytes.length / BYTES_PER_KB).toFixed(1)} KB`);
  }
  const manifest = { commit, time: new Date().toISOString(), heights };
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(heights));
} finally {
  await browser.close();
}
