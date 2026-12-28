import type { Page } from '@playwright/test';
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
const DOCKED_LABEL_WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_ANDROID,
  WIDTH.PHONE_COMPACT,
  WIDTH.PHONE,
  WIDTH.PHONE_LANDSCAPE,
  WIDTH.TABLET,
  WIDTH.DESKTOP,
];
const TALLEST_ZONE = 'America/Argentina/Buenos_Aires';
const MAX_SPARE_PX = 48;
const MIN_ARROW_GAP_PX = 8;
const MIN_NAME_GAP_PX = 6;
const MAX_ARROW_GAP_PX = 32;
const LONG_NAME_ZONES = [
  TALLEST_ZONE,
  'America/Argentina/Rio_Gallegos',
  'America/North_Dakota/New_Salem',
  'Europe/London',
  'Asia/Dubai',
];
const LOCALES = [
  { name: 'en', path: '/', locale: 'en-US' },
  { name: 'pt', path: '/pt', locale: 'pt-BR' },
] as const;

const panel = (page: Page) => page.getByTestId('contact-timezone');

async function openLivePanel(page: Page) {
  await scrollToClockPanel(page);
  await expect(panel(page)).toBeVisible({ timeout: ISLAND_READY_TIMEOUT_MS });
  await expect(page.getByTestId('ctz-place')).not.toBeEmpty();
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

    test('share one row under the map, in two equal columns across the panel', {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await freezeMotion(page);
      await page.clock.setFixedTime(ONLINE);
      await page.goto(path);
      await openLivePanel(page);

      const misplaced: string[] = [];
      for (const width of DOCKED_LABEL_WIDTHS) {
        await atWidth(page, width);
        const faults = await panel(page).evaluate(
          (root, [maxGap = 0, oneLineFrom = 0, minArrowGap = 0, minNameGap = 0]) => {
            const box = (selector: string) =>
              root.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
            const map = box('.ctz-map-frame');
            const erik = box('[data-testid="ctz-label-erik"]');
            const you = box('[data-testid="ctz-label-you"]');
            const clocks = [...root.querySelectorAll('.ctz-clock')].map((clock) =>
              clock.getBoundingClientRect(),
            );
            const arrow = box('.ctz-clock-link');
            const [left = new DOMRect(), right = new DOMRect()] = clocks;
            const [leftTime = 0, rightTime = 0] = [...root.querySelectorAll('.ctz-clock-time')].map(
              (time) => time.getBoundingClientRect().top,
            );
            const [erikClock, youClock] = [...root.querySelectorAll('.ctz-clock')];
            const inkRight = Math.max(
              ...[...(erikClock?.children ?? [])].map((part) => part.getBoundingClientRect().right),
            );
            const inkLeft = Math.min(
              ...[...(youClock?.children ?? [])].map((part) => part.getBoundingClientRect().left),
            );
            return [
              ...(erik.top >= map.bottom ? [] : ['the first label is on the map']),
              ...(Math.abs(you.top - erik.top) < 1 && you.left > erik.right
                ? []
                : ['the labels are not side by side']),
              ...(Math.abs(erik.left - map.left) < 1 &&
              Math.abs(you.right - map.right) < 1 &&
              Math.abs(erik.width - you.width) < 1
                ? []
                : ['the labels are not two equal columns across the panel']),
              ...(left.right <= arrow.left && arrow.right <= right.left && left.top === right.top
                ? []
                : ['the clocks and the arrow do not share one row']),
              ...(Math.abs(leftTime - rightTime) < 1 ? [] : ['one clock wraps and the other not']),
              ...(root.ownerDocument.documentElement.clientWidth < oneLineFrom ||
              [erikClock, youClock].every((clock) => {
                const [name, time] = [...(clock?.children ?? [])].map((part) =>
                  part.getBoundingClientRect(),
                );
                return (name?.bottom ?? 0) > (time?.top ?? 0);
              })
                ? []
                : ['the name is not on the line of its time']),
              ...(arrow.left - inkRight <= maxGap && inkLeft - arrow.right <= maxGap
                ? []
                : ['the clocks drift away from the arrow']),
              ...(arrow.left - inkRight >= minArrowGap && inkLeft - arrow.right >= minArrowGap
                ? []
                : ['the clocks crowd the arrow']),
              ...([erikClock, youClock].every((clock) => {
                const [name = new DOMRect(), time = new DOMRect()] = [
                  ...(clock?.children ?? []),
                ].map((part) => part.getBoundingClientRect());
                return name.bottom <= time.top || time.left - name.right >= minNameGap;
              })
                ? []
                : ['a name crowds its time']),
            ];
          },
          [MAX_ARROW_GAP_PX, WIDTH.PHONE, MIN_ARROW_GAP_PX, MIN_NAME_GAP_PX],
        );
        misplaced.push(...faults.map((fault) => `${width}px: ${fault}`));
      }

      expect(misplaced, 'labels out of the column under the map').toEqual([]);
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
