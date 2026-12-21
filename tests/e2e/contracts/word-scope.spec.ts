import { lastLineOrphansIn } from '@/tests/e2e/_helpers/line-words';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';
import { lastLineOrphans, splitWords } from '@/tests/e2e/_helpers/words';

const SCOPE = 'main';
const MONO = 'font: 16px/1.5 monospace; margin: 0;';
const NARROW = `${MONO} width: 5.5ch; word-break: break-all;`;
const SHORT_LINE = `${MONO} width: 12ch;`;
const LINE_SELECTOR = '.line';
const TAIL_MAX_CHARS = 5;

async function show(page: Page, body: string): Promise<void> {
  await page.setContent(`<!doctype html><html><body>${body}</body></html>`);
}

function linesOf(page: Page, selector: string): Promise<number> {
  return page.evaluate((target) => {
    const element = document.querySelector(String(target));
    if (!element) throw new Error(`no ${String(target)} in the synthetic page`);
    const range = document.createRange();
    range.selectNodeContents(element);
    const tops = [...range.getClientRects()]
      .filter((rect) => rect.width > 0)
      .map((rect) => Math.round(rect.top));
    return new Set(tops).size;
  }, selector);
}

const EMPTY_SCOPES = [
  {
    name: 'is missing',
    body: '<div><p>words outside the measured region</p></div>',
    reason: /matched 0/,
  },
  {
    name: 'matches twice',
    body: '<main><p>first region</p></main><main><p>second region</p></main>',
    reason: /matched 2/,
  },
  {
    name: 'holds only hidden text',
    body: '<main><p hidden>hidden words</p></main>',
    reason: /no visible word/,
  },
  { name: 'holds no text', body: '<main><div></div></main>', reason: /no visible word/ },
] as const;

test.describe('the word helpers measure the region they are given', {
  tag: '@cross-browser',
}, () => {
  for (const scope of EMPTY_SCOPES) {
    test(`splitWords fails when the region ${scope.name}`, async ({ page }) => {
      await show(page, scope.body);
      await expect(
        splitWords(page, SCOPE),
        'a region with nothing measured would report no broken word and pass without reading the page',
      ).rejects.toThrow(scope.reason);
    });

    test(`lastLineOrphans fails when the region ${scope.name}`, async ({ page }) => {
      await show(page, scope.body);
      await expect(
        lastLineOrphans(page, SCOPE),
        'a region with nothing measured would report no orphan and pass without reading the page',
      ).rejects.toThrow(scope.reason);
    });
  }

  test('splitWords reports a word broken after a letter', async ({ page }) => {
    await show(page, `<main><p style="${NARROW}">aaaaabbbb</p></main>`);
    expect(await linesOf(page, 'p')).toBe(2);
    expect(await splitWords(page, SCOPE)).toEqual([{ word: 'aaaaabbbb', host: 'p', breaks: 'a' }]);
  });

  test('splitWords accepts a word broken after an underscore', async ({ page }) => {
    await show(page, `<main><p style="${NARROW}">aaaa_bbbb</p></main>`);
    expect(await linesOf(page, 'p')).toBe(2);
    expect(await splitWords(page, SCOPE)).toEqual([]);
  });

  test('lastLineOrphans reports a short token alone on the last line', async ({ page }) => {
    await show(page, `<main><p style="${SHORT_LINE}">aaaaaaaaaa bb</p></main>`);
    expect(await linesOf(page, 'p')).toBe(2);
    expect(await lastLineOrphans(page, SCOPE)).toEqual([{ word: 'bb', host: 'p', breaks: '' }]);
  });

  test('lastLineOrphans accepts a long token alone on the last line', async ({ page }) => {
    await show(page, `<main><p style="${SHORT_LINE}">aaaaaaaaaa bbbbbbbbb</p></main>`);
    expect(await linesOf(page, 'p')).toBe(2);
    expect(await lastLineOrphans(page, SCOPE)).toEqual([]);
  });
});

test.describe('the per-element orphan helper measures the elements it is given', {
  tag: '@cross-browser',
}, () => {
  test('lastLineOrphansIn fails when no element matches', async ({ page }) => {
    await show(page, '<main><p>words in another element</p></main>');
    await expect(
      lastLineOrphansIn(page, LINE_SELECTOR, TAIL_MAX_CHARS),
      'a selector that matches nothing would report no orphan and pass without reading the page',
    ).rejects.toThrow(/matched no element/);
  });

  test('lastLineOrphansIn fails when the matched elements hold no word', async ({ page }) => {
    await show(page, '<main><p class="line"></p><p class="line"> </p></main>');
    await expect(
      lastLineOrphansIn(page, LINE_SELECTOR, TAIL_MAX_CHARS),
      'elements with nothing measured would report no orphan and pass without reading the page',
    ).rejects.toThrow(/no word to measure/);
  });

  test('lastLineOrphansIn reports the element whose last line holds a short token alone', async ({
    page,
  }) => {
    await show(
      page,
      `<main><p class="line" style="${SHORT_LINE}">aaaaaaaaaa bb</p><p class="line" style="${SHORT_LINE}">aaaaaaaaaa bbbbbbbbb</p><p class="line"></p></main>`,
    );
    expect(await lastLineOrphansIn(page, LINE_SELECTOR, TAIL_MAX_CHARS)).toEqual([
      { word: 'bb', host: 'p.line', line: 'aaaaaaaaaa bb' },
    ]);
  });
});
