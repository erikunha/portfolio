import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import {
  buildOgHtml,
  isOgImageStale,
  ogImageFile,
  ogRecordFile,
} from '../codegen/generate-og-image';

const ROOT = join(import.meta.dirname, '../..');
let copy = '';

beforeAll(() => {
  copy = mkdtempSync(join(tmpdir(), 'og-image-record-'));
});

afterAll(() => {
  rmSync(copy, { recursive: true, force: true });
});

describe.each(Object.values(SITE_LOCALE))('the record of the %s social image', (locale) => {
  const files = [ogImageFile(locale), ogRecordFile(locale)];
  const page = () => buildOgHtml(locale);
  const restore = () => {
    for (const file of files) {
      mkdirSync(dirname(join(copy, file)), { recursive: true });
      cpSync(join(ROOT, file), join(copy, file));
    }
  };

  it('shows frontend, backend and applied AI together under the headline', () => {
    const focus = locale === SITE_LOCALE.pt ? 'IA aplicada' : 'Applied AI';
    expect(page()).toContain(`FRONTEND &bull; BACKEND &bull; ${focus}`);
  });

  it('matches the committed image and its inputs: run `pnpm regenerate` when it does not', () => {
    expect(isOgImageStale(page(), ROOT, locale)).toBe(false);
  });

  it.each(files)('calls the image stale when %s changes', (file) => {
    restore();
    expect(isOgImageStale(page(), copy, locale)).toBe(false);
    writeFileSync(join(copy, file), 'changed');
    expect(isOgImageStale(page(), copy, locale)).toBe(true);
  });

  it('calls the image stale when the page it was made from changes', () => {
    restore();
    expect(isOgImageStale(`${page()} `, copy, locale)).toBe(true);
  });

  it('calls the image stale when there is no record', () => {
    restore();
    rmSync(join(copy, ogRecordFile(locale)));
    expect(isOgImageStale(page(), copy, locale)).toBe(true);
  });
});
