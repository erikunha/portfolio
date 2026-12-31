import { githubCityCanvas } from '@/content/github-city-canvas';
import { SITE_LOCALE } from '@/content/site-locale';
import { boxOf, settleFrames, VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { DEFAULT_TEXT, DOUBLE_TEXT, setTextSize } from '@/tests/e2e/_helpers/large-text';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const SECTION = '#sec-github';
const NEIGHBOUR_TEXT = '#sec-git-log p';
const EDGE = 16;
const ROUNDING = 1.5;
const DRAW_TIMEOUT_MS = 15_000;

const textLeft = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().left;
    });

const RANGE_HALVES = ['first-child', 'last-child'].map(
  (half) => `${SECTION} .github-city-range [aria-hidden] > span:${half}`,
);

const lines = (page: Page, selector: string) =>
  page.locator(selector).evaluate((node) => {
    const range = document.createRange();
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const tops = new Set<number>();
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (text.parentElement?.closest('.sr-only') || !text.textContent?.trim()) continue;
      range.selectNodeContents(text);
      for (const box of range.getClientRects()) tops.add(Math.round(box.top));
    }
    return tops.size;
  });

async function open(page: Page, path: string, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto(path);
  await waitForHydration(page, SECTION);
}

test.describe('city section on a narrow screen', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const path of ['/', '/pt']) {
    for (const size of [VIEWPORTS.PHONE_NARROW, VIEWPORTS.PHONE, VIEWPORTS.TABLET]) {
      test(`${path} starts its text where its neighbours do at ${size.width}`, async ({ page }) => {
        await open(page, path, size);
        const neighbour = await textLeft(page, NEIGHBOUR_TEXT);
        const copy = await textLeft(page, `${SECTION} h3`);
        expect(Math.abs(copy - neighbour)).toBeLessThanOrEqual(ROUNDING);
      });
    }

    test(`${path} keeps both signed line counts readable at double text size`, async ({ page }) => {
      await open(page, path, VIEWPORTS.PHONE_NARROW);
      const counts = page.locator(`${SECTION} .github-city-diff dd`);
      await expect(counts).toHaveText([/^\+[\d.,]+$/, /^-[\d.,]+$/]);
      await setTextSize(page, DOUBLE_TEXT);
      for (const count of await counts.all()) {
        await expect(count).toBeVisible();
        expect(await count.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      }
    });

    test(`${path} keeps its lines whole on small phones`, async ({ page }) => {
      await open(page, path, VIEWPORTS.PHONE_NARROW);
      expect(await lines(page, `${SECTION} h3`)).toBe(2);
      expect(await lines(page, `${SECTION} .github-city-copy a`)).toBe(1);
      for (const half of RANGE_HALVES) expect(await lines(page, half)).toBe(1);
      await page.setViewportSize(VIEWPORTS.PHONE);
      expect(await lines(page, `${SECTION} .github-city-range`)).toBe(1);
      await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
      await setTextSize(page, DOUBLE_TEXT);
      for (const half of RANGE_HALVES) expect(await lines(page, half)).toBe(1);
      expect(await lines(page, `${SECTION} .github-city-range`)).toBe(2);
      await page.setViewportSize(VIEWPORTS.PHONE);
      const heading = page.locator(`${SECTION} h3`);
      expect(await heading.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      const edges = await boxOf(heading, 'GitHub heading');
      expect(edges.x + edges.width).toBeLessThanOrEqual(VIEWPORTS.PHONE.width);
      const { countBottom, labelTop } = await page
        .locator(`${SECTION} .github-city-total`)
        .evaluate((total) => {
          const box = (selector: string) => {
            const child = total.querySelector(selector);
            if (!child?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
              throw new Error(`Expected visible city total child: ${selector}`);
            }
            const rect = child.getBoundingClientRect();
            if (!rect.width || !rect.height) throw new Error(`Empty city total box: ${selector}`);
            return rect;
          };
          return { countBottom: box(':scope > b').bottom, labelTop: box(':scope > span').top };
        });
      expect(labelTop).toBeLessThan(countBottom);
    });
  }
});

const BIGGEST = 'portfolio #562';
const LONG_NAMES = ['devopsdays/devopsdays-web #16280', 'backend-br/opensource-br #168'];

const choose = async (page: Page, name: string) => {
  const range = page.locator(`${SECTION} input[type=range]`);
  const numbered = `${name.split(' ')[1]} `;
  const places = await range.evaluate((input: HTMLInputElement, wanted) => {
    input.focus();
    return Array.from({ length: Number(input.max) + 1 }, (_, at) => at)
      .reverse()
      .filter((at) => {
        input.value = String(at);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return input.getAttribute('aria-valuetext')?.startsWith(wanted);
      });
  }, numbered);
  for (const place of places) {
    await range.fill(String(place));
    await settleFrames(page);
    const head = await page.locator(`${SECTION} .city-canvas-box > :first-child`).textContent();
    if (head?.startsWith(name)) return true;
  }
  return false;
};

test.describe('city card with a long repository name', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const size of [VIEWPORTS.PHONE, VIEWPORTS.DESKTOP]) {
    for (const scale of [DEFAULT_TEXT, DOUBLE_TEXT]) {
      for (const name of LONG_NAMES) {
        test(`shows ${name} whole and clear of its building at ${size.width} and ${scale}%`, async ({
          page,
        }) => {
          await open(page, '/', size);
          await setTextSize(page, scale);
          await scrollToCenter(page.locator(`${SECTION} .github-city`));
          await expect(page.locator(`${SECTION} input[type=range]`)).toBeEnabled({
            timeout: DRAW_TIMEOUT_MS,
          });
          expect(await choose(page, name)).toBe(true);
          const seen = await page.locator(`${SECTION} .city-canvas-box`).evaluate((card) => {
            const head = card.firstElementChild;
            const layer = card.parentElement?.getBoundingClientRect();
            const line = card.parentElement?.querySelector<HTMLElement>('i');
            const [x = 0, y = 0] = (line?.style.transform.match(/-?[\d.]+/g) ?? []).map(Number);
            const box = card.getBoundingClientRect();
            const anchor = { x: (layer?.left ?? 0) + x, y: (layer?.top ?? 0) + y };
            return {
              whole: Boolean(head && head.scrollWidth <= head.clientWidth),
              covers:
                anchor.x > box.left &&
                anchor.x < box.right &&
                anchor.y > box.top &&
                anchor.y < box.bottom,
              inside: box.left >= 0 && box.right <= document.documentElement.clientWidth,
            };
          });
          expect(seen).toEqual({ whole: true, covers: false, inside: true });
        });
      }
    }
  }
});

test.describe('city card of the biggest pull request', () => {
  test.use({ reducedMotion: 'reduce' });

  for (const path of ['/', '/pt']) {
    test(`says its files and lines on one line on a phone at ${path}`, async ({ page }) => {
      await open(page, path, VIEWPORTS.PHONE);
      await scrollToCenter(page.locator(`${SECTION} .github-city`));
      await expect(page.locator(`${SECTION} input[type=range]`)).toBeEnabled({
        timeout: DRAW_TIMEOUT_MS,
      });
      expect(await choose(page, BIGGEST)).toBe(true);
      const foot = page.locator(`${SECTION} .city-canvas-box > :last-child`);
      await expect(foot).toHaveText(
        path === '/' ? /files · [\d,]+ lines$/ : /arquivos · [\d.]+ linhas$/,
      );
      expect(await lines(page, `${SECTION} .city-canvas-box > :last-child`)).toBe(1);
    });
  }
});

test.describe('city numbers while it builds', () => {
  test('run at the size and colour of the served figure', async ({ page }) => {
    await open(page, '/', VIEWPORTS.DESKTOP);
    await scrollToCenter(page.locator(`${SECTION} .github-city`));
    const copy = page.locator(`${SECTION} .github-city-total b [data-tally]`);
    await expect(copy).toBeAttached({ timeout: DRAW_TIMEOUT_MS });
    const looks = await copy.evaluate((node) => {
      const of = (element: Element) => {
        const { fontSize, color } = getComputedStyle(element);
        return `${fontSize} ${color}`;
      };
      return [of(node), of(node.parentElement ?? node)];
    });
    expect(looks[0]).toBe(looks[1]);
  });
});

test.describe('city section header on a phone', () => {
  test('has no solid band behind it', async ({ page }) => {
    await open(page, '/', VIEWPORTS.PHONE);
    await expect(page.locator(`${SECTION} header`)).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
  });
});

test.describe('city card', () => {
  for (const size of [VIEWPORTS.DESKTOP, VIEWPORTS.PHONE]) {
    test(`is whole and unfaded inside the window at ${size.width}`, async ({ page }) => {
      await open(page, '/', size);
      await scrollToCenter(page.locator(`${SECTION} .github-city`));
      const range = page.getByRole('slider', { name: githubCityCanvas[SITE_LOCALE.en].step });
      await expect(range).toBeEnabled({ timeout: DRAW_TIMEOUT_MS });
      await range.focus();
      const card = page.locator(`${SECTION} .city-canvas-box`);
      for (const key of ['Home', 'ArrowRight', 'End', 'ArrowLeft']) {
        await page.keyboard.press(key);
        await expect(card).toBeVisible();
        const seen = await card.evaluate((node) => {
          const box = node.getBoundingClientRect();
          let faded = false;
          for (let at: Element | null = node; at; at = at.parentElement) {
            faded ||= getComputedStyle(at).maskImage !== 'none';
          }
          const header = [...document.querySelectorAll('body header')]
            .filter((bar) => /fixed|sticky/.test(getComputedStyle(bar).position))
            .reduce((low, bar) => Math.max(low, bar.getBoundingClientRect().bottom), 0);
          const layer = node.parentElement;
          const copy = node.closest('.github-city')?.querySelector('[data-city-copy]');
          return {
            above: Number(layer && getComputedStyle(layer).zIndex),
            veil: Number(copy && getComputedStyle(copy).zIndex),
            header,
            top: box.top,
            bottom: window.innerHeight - box.bottom,
            left: box.left,
            right: document.documentElement.clientWidth - box.right,
            faded,
          };
        });
        expect(seen.faded).toBe(false);
        expect(seen.above).toBeGreaterThan(seen.veil);
        expect(seen.top - seen.header).toBeGreaterThanOrEqual(EDGE);
        expect(seen.bottom).toBeGreaterThanOrEqual(EDGE);
        expect(seen.left).toBeGreaterThanOrEqual(EDGE);
        expect(seen.right).toBeGreaterThanOrEqual(EDGE);
      }
    });
  }
});
