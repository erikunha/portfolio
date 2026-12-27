import type { Page } from '@playwright/test';
import { KNOWN_ZONES } from '@/content/world-map';
import { scrollToClockPanel } from '@/tests/e2e/_helpers/contact-journey';
import {
  RESERVED_BAND_WIDTHS,
  settleFrames,
  VIEWPORTS,
  WIDTH,
} from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, test } from '@/tests/e2e/_helpers/test';

const SUBPIXEL_PX = 1;
const ISLAND_READY_TIMEOUT_MS = 20_000;
const OFF_HOURS = new Date('2026-11-07T15:00:00Z');
const ONLINE = new Date('2026-11-02T15:00:00Z');
const NARROWEST_SIDE_BY_SIDE_MAP_WIDTHS = [480, 491];
const MAP_LABEL_WIDTHS = [
  ...NARROWEST_SIDE_BY_SIDE_MAP_WIDTHS,
  WIDTH.PHONE_LANDSCAPE,
  WIDTH.ZOOM_200_SMALL,
  WIDTH.TABLET,
  WIDTH.DESKTOP,
];
const TALLEST_ZONE = 'America/Argentina/Buenos_Aires';
const MAX_SPARE_PX = 48;
const LONG_NAME_ZONES = [
  TALLEST_ZONE,
  'America/Argentina/Rio_Gallegos',
  'America/North_Dakota/New_Salem',
  'Europe/London',
];
const LOCALES = [
  { name: 'en', path: '/', locale: 'en-US' },
  { name: 'pt', path: '/pt', locale: 'pt-BR' },
] as const;

const panel = (page: Page) => page.getByTestId('contact-timezone');

async function openLivePanel(page: Page) {
  await scrollToClockPanel(page);
  await expect(panel(page)).toBeVisible({ timeout: ISLAND_READY_TIMEOUT_MS });
}

async function atWidth(page: Page, width: number) {
  await page.setViewportSize({ width, height: VIEWPORTS.DESKTOP.height });
  await settleFrames(page);
}

const measureHost = (page: Page) =>
  page.locator('.ctz-host').evaluate((host) => {
    const top = host.getBoundingClientRect().top;
    const last = host.lastElementChild ?? host;
    const panel = host.querySelector('.ctz');
    return {
      reserved: Number.parseFloat(getComputedStyle(host).minHeight),
      content: last.getBoundingClientRect().bottom - top,
      overflow: panel ? panel.scrollWidth - panel.clientWidth : Number.NaN,
      map: (host.querySelector('.ctz-map')?.getBoundingClientRect().top ?? Number.NaN) - top,
    };
  });

for (const { name, path, locale } of LOCALES) {
  for (const timezoneId of LONG_NAME_ZONES) {
    for (const [hours, instant] of [
      ['off hours', OFF_HOURS],
      ['online', ONLINE],
    ] as const) {
      test.describe(`the timezone panel, ${name}, ${timezoneId}, ${hours}`, () => {
        test.use({ locale, timezoneId });

        test('fits its reserve and keeps the map where the loading panel drew it', {
          tag: '@cross-browser',
        }, async ({ page }) => {
          await freezeMotion(page);
          await page.clock.setFixedTime(instant);
          await page.goto(path);

          const loading = new Map<number, number>();
          for (const width of RESERVED_BAND_WIDTHS) {
            await atWidth(page, width);
            loading.set(width, (await measureHost(page)).map);
          }
          await openLivePanel(page);

          const moved: string[] = [];
          const spare = new Map<number, number>();
          for (const width of RESERVED_BAND_WIDTHS) {
            await atWidth(page, width);
            const live = await measureHost(page);
            const before = loading.get(width) ?? Number.NaN;
            spare.set(
              live.reserved,
              Math.min(
                spare.get(live.reserved) ?? Number.POSITIVE_INFINITY,
                live.reserved - live.content,
              ),
            );
            if (!(live.content - live.reserved < SUBPIXEL_PX)) {
              moved.push(`${width}px: ${live.content} in ${live.reserved}`);
            }
            if (!(live.overflow < SUBPIXEL_PX)) {
              moved.push(`${width}px: the text runs ${live.overflow}px past the panel`);
            }
            if (!(Math.abs(live.map - before) < SUBPIXEL_PX)) {
              moved.push(`${width}px: map at ${before}, then ${live.map}`);
            }
          }

          expect(moved, 'widths where the live panel moves the page or the map').toEqual([]);
          if (timezoneId === TALLEST_ZONE && hours === 'online') {
            expect(
              [...spare].filter(([, left]) => left > MAX_SPARE_PX),
              'reserves far above the tallest panel, as [reserve, spare]',
            ).toEqual([]);
          }
        });
      });
    }
  }

  test.describe(`the map labels, ${name}`, () => {
    test.use({ locale, timezoneId: 'Europe/Berlin' });

    test('stay inside the map and cover no pin or other label for any zone with a known place', {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await freezeMotion(page);
      await page.clock.setFixedTime(ONLINE);
      await page.goto(path);
      await openLivePanel(page);
      const zones = await page.evaluate(
        (keys) =>
          keys.map(
            (timeZone) => new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone,
          ),
        Object.keys(KNOWN_ZONES),
      );
      const search = page.locator('.ctz-input');

      const covered: string[] = [];
      for (const width of MAP_LABEL_WIDTHS) {
        await atWidth(page, width);
        for (const zone of zones) {
          await search.fill(zone);
          await search.press('ArrowDown');
          await search.press('Enter');
          await expect(page.getByTestId('ctz-detected')).toContainText(zone);
          const hits = await panel(page).evaluate((root) => {
            const boxes = (selector: string) =>
              [...root.querySelectorAll<HTMLElement>(selector)].map((element) => ({
                id: `${element.className} ${element.dataset.tone}`,
                box: element.getBoundingClientRect(),
              }));
            const cross = (a: DOMRect, b: DOMRect) =>
              a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
            const labels = boxes('.ctz-label');
            const [first, second] = labels;
            const map = root.querySelector('.ctz-map')?.getBoundingClientRect() ?? new DOMRect();
            const outside = (box: DOMRect) =>
              box.left < map.left - 1 ||
              box.right > map.right + 1 ||
              box.top < map.top - 1 ||
              box.bottom > map.bottom + 1;
            return [
              ...labels
                .filter((label) => outside(label.box))
                .map((label) => `${label.id} leaves the map`),
              ...labels.flatMap((label) =>
                boxes('.ctz-pin')
                  .filter((pin) => cross(label.box, pin.box))
                  .map((pin) => `${label.id} covers ${pin.id}`),
              ),
              ...(first && second && cross(first.box, second.box) ? ['labels cross'] : []),
            ];
          });
          covered.push(...hits.map((hit) => `${width}px ${zone}: ${hit}`));
        }
      }

      expect(covered, 'labels that leave the map, hide a pin or hide each other').toEqual([]);
    });
  });

  test.describe(`the timezone panel without script, ${name}`, () => {
    test.use({ locale, javaScriptEnabled: false, viewport: VIEWPORTS.PHONE });

    test('keeps no room for a live panel that cannot come', {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.goto(path);

      const { reserved, content } = await measureHost(page);
      const height = await page
        .locator('.ctz-host')
        .evaluate((host) => host.getBoundingClientRect().height);

      expect(reserved || 0).toBe(0);
      expect(height - content).toBeLessThan(VIEWPORTS.PHONE.width / 10);
    });
  });
}
