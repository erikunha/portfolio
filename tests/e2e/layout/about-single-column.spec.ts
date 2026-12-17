import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const LOCALES = [
  { name: 'en', path: '/' },
  { name: 'pt', path: '/pt' },
] as const;
const WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE,
  WIDTH.TABLET,
  WIDTH.LAPTOP,
  WIDTH.DESKTOP,
  WIDTH.DESKTOP_WIDE,
];
const VIEWPORT_HEIGHT = 900;
const SUBPIXEL_PX = 1;
const MAX_PROSE_CH = 80;

test.describe('About is one column', () => {
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      test(`${locale.name} at ${width}px: every panel spans the same full width and stacks, with no sideways scroll`, {
        tag: '@cross-browser',
      }, async ({ page }) => {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await gotoSettled(page, locale.path);

        const layout = await page.evaluate((maxCh) => {
          const panels = [...document.querySelectorAll<HTMLElement>('#sec-readme .panel')].map(
            (panel) => {
              const box = panel.getBoundingClientRect();
              return { left: box.left, width: box.width, top: box.top, bottom: box.bottom };
            },
          );
          const body = document.querySelector<HTMLElement>('#sec-readme .about-stack');
          const bodyBox = body?.getBoundingClientRect();
          const prose = document.querySelector<HTMLElement>('#sec-readme .ab-prose p');
          const proseStyle = prose ? getComputedStyle(prose) : null;
          const probe = document.createElement('span');
          probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${proseStyle?.font ?? ''};letter-spacing:${proseStyle?.letterSpacing ?? ''}`;
          probe.textContent = '0'.repeat(maxCh);
          document.body.append(probe);
          const maxProseWidth = probe.getBoundingClientRect().width;
          probe.remove();
          return {
            panels,
            bodyWidth: bodyBox?.width ?? 0,
            bodyLeft: bodyBox?.left ?? 0,
            proseWidth: prose?.getBoundingClientRect().width ?? 0,
            maxProseWidth,
            page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        }, MAX_PROSE_CH);

        expect(layout.panels).toHaveLength(5);
        let previousBottom = Number.NEGATIVE_INFINITY;
        for (const [index, panel] of layout.panels.entries()) {
          expect(
            Math.abs(panel.width - layout.bodyWidth),
            `panel ${index} is not the full width of the section body`,
          ).toBeLessThanOrEqual(SUBPIXEL_PX);
          expect(
            Math.abs(panel.left - layout.bodyLeft),
            `panel ${index} does not start at the left edge of the section body`,
          ).toBeLessThanOrEqual(SUBPIXEL_PX);
          expect(
            panel.top,
            `panel ${index} sits beside the one before it, not below it`,
          ).toBeGreaterThanOrEqual(previousBottom - SUBPIXEL_PX);
          previousBottom = panel.bottom;
        }
        expect(
          layout.proseWidth,
          'whoami prose runs wider than the readable line length',
        ).toBeLessThanOrEqual(layout.maxProseWidth + SUBPIXEL_PX);
        expect(layout.page, 'the page scrolls sideways').toBeLessThanOrEqual(0);
      });
    }
  }
});
