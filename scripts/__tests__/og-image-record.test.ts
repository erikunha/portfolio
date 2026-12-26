import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildOgHtml,
  isOgImageStale,
  OG_IMAGE_PATH,
  OG_RECORD_PATH,
} from '../codegen/generate-og-image';

const ROOT = join(import.meta.dirname, '../..');
let copy = '';

const restore = () => {
  for (const file of [OG_IMAGE_PATH, OG_RECORD_PATH]) {
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    cpSync(join(ROOT, file), join(copy, file));
  }
};

beforeAll(() => {
  copy = mkdtempSync(join(tmpdir(), 'og-image-record-'));
});

afterAll(() => {
  rmSync(copy, { recursive: true, force: true });
});

describe('the record of what public/og.png was made from', () => {
  it('matches the committed image and its inputs: run `pnpm regenerate` when it does not', () => {
    expect(isOgImageStale()).toBe(false);
  });

  it.each([OG_IMAGE_PATH, OG_RECORD_PATH])('calls the image stale when %s changes', (file) => {
    restore();
    expect(isOgImageStale(buildOgHtml(), copy)).toBe(false);
    writeFileSync(join(copy, file), 'changed');
    expect(isOgImageStale(buildOgHtml(), copy)).toBe(true);
  });

  it('calls the image stale when the page it was made from changes', () => {
    restore();
    expect(isOgImageStale(`${buildOgHtml()} `, copy)).toBe(true);
  });

  it('calls the image stale when there is no record', () => {
    restore();
    rmSync(join(copy, OG_RECORD_PATH));
    expect(isOgImageStale(buildOgHtml(), copy)).toBe(true);
  });
});
