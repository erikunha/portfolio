import { appendFile, mkdir, writeFile } from 'node:fs/promises';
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
  const { shots, heights, leftOut } = await captureShots(browser, baseUrl);
  await mkdir(directory, { recursive: true });
  for (const { asset, bytes, width, height, quality } of shots) {
    await writeFile(join(directory, asset), bytes);
    const format = bytes.toString('latin1').startsWith('RIFF') ? 'webp' : 'avif';
    const weight = (bytes.length / BYTES_PER_KB).toFixed(1);
    console.log(`${asset} ${width}x${height} ${format} q${quality} ${weight} KB`);
  }
  const manifest = { commit, time: new Date().toISOString(), heights };
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(heights));
  const notes = leftOut.map((asset) => `Left out, its data read as unavailable: ${asset}`);
  for (const note of notes) console.log(note);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) await appendFile(summary, notes.map((note) => `${note}\n\n`).join(''));
} finally {
  await browser.close();
}
