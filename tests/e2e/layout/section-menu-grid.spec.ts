import { SECTION_REGISTRY } from '@/content/section-registry';
import { VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { menuSettled, stubMenuPictures } from '@/tests/e2e/_helpers/menu-pictures';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const MENU_PHONE_WIDTHS = [
  WIDTH.PHONE_ANDROID,
  WIDTH.PHONE_COMPACT,
  WIDTH.PHONE,
  WIDTH.PHONE_ANDROID_LARGE,
];
const DRAWER = '#section-drawer';
const SUBPIXEL_PX = 0.6;
const RING_CLEARANCE_PX = 2;
const LABEL_ROOM_PX = 4;
const SENTENCE_GAP_PX = { phone: 12, desktop: 16 };

const boxes = (page: Page, selector: string) =>
  page.locator(`${DRAWER} ${selector}`).evaluateAll((nodes) =>
    nodes
      .map((node) => node.getBoundingClientRect())
      .filter(({ width }) => width > 0)
      .map(({ left, right, top, width, height }) => ({ left, right, top, width, height })),
  );

const pageButtons = (page: Page) =>
  page.locator(`${DRAWER} .wm-links a`).evaluateAll((links) =>
    links.map((link) => {
      const label = document.createRange();
      label.selectNodeContents(link);
      const text = label.getBoundingClientRect();
      const { left, right, top, width } = link.getBoundingClientRect();
      const { borderTopStyle: border } = getComputedStyle(link);
      return {
        left,
        right,
        top,
        width,
        border,
        room: Math.min(text.left - left, right - text.right),
      };
    }),
  );

async function openMenuAt(page: Page, path: string, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await stubMenuPictures(page);
  await gotoSettled(page, path);
  await openSectionMenu(page);
  await expect(page.locator(`${DRAWER} .wm-clip`)).toHaveCount(SECTION_REGISTRY.length);
}

const spread = (values: number[]) => Math.max(...values) - Math.min(...values);

for (const path of ['/', '/pt']) {
  for (const [size, viewport] of [
    ['phone', VIEWPORTS.PHONE],
    ['desktop', VIEWPORTS.DESKTOP],
  ] as const) {
    test(`${path} draws every part of the page strip at one size on the ${size}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openMenuAt(page, path, viewport);
      const parts = await boxes(page, '.wm-clip');

      expect(parts).toHaveLength(SECTION_REGISTRY.length);
      expect(spread(parts.map(({ width }) => width)), 'widths').toBeLessThan(SUBPIXEL_PX);
      expect(spread(parts.map(({ height }) => height)), 'heights').toBeLessThan(SUBPIXEL_PX);
    });
  }

  test(`${path} draws every strip picture whole at the width of its part`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openMenuAt(page, path, VIEWPORTS.DESKTOP);
    const pictures = page.locator(`${DRAWER} .wm-clip img`);
    await expect
      .poll(() =>
        pictures.evaluateAll((images: HTMLImageElement[]) =>
          images.map((image) => {
            const part = image.closest('.wm-clip');
            const drawn = image.getBoundingClientRect();
            const top = part ? part.getBoundingClientRect().top + part.clientTop : Number.NaN;
            return {
              fills: Math.round(drawn.width) === part?.clientWidth,
              startsAtTop: Math.abs(drawn.top - top) < 1,
              keepsItsShape:
                Math.abs(drawn.height * image.naturalWidth - drawn.width * image.naturalHeight) <
                image.naturalWidth,
              loaded: image.naturalWidth > 0,
            };
          }),
        ),
      )
      .toEqual(
        SECTION_REGISTRY.map(() => ({
          fills: true,
          startsAtTop: true,
          keepsItsShape: true,
          loaded: true,
        })),
      );
  });

  for (const [size, viewport, gap] of [
    ['phone', VIEWPORTS.PHONE, SENTENCE_GAP_PX.phone],
    ['desktop', VIEWPORTS.DESKTOP, SENTENCE_GAP_PX.desktop],
  ] as const) {
    test(`${path} leaves room above the sentence on the ${size}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openMenuAt(page, path, viewport);
      await menuSettled(page);
      const [view] = await boxes(page, '.wm-view');
      const [line] = await boxes(page, '.wm-line');

      expect((line?.top ?? 0) - (view?.top ?? 0) - (view?.height ?? 0)).toBeCloseTo(gap, 0);
    });
  }

  for (const width of MENU_PHONE_WIDTHS) {
    test(`${path} keeps the menu controls on one row at ${width}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openMenuAt(page, path, { width, height: VIEWPORTS.PHONE.height });
      const controls = await boxes(page, '.wm-top :is(button, a)');

      expect(controls).toHaveLength(4);
      expect(spread(controls.map(({ top, height }) => top + height / 2))).toBeLessThan(SUBPIXEL_PX);
    });
  }

  for (const width of [WIDTH.PHONE_NARROW, ...MENU_PHONE_WIDTHS]) {
    test(`${path} stacks the page buttons two, one and two at ${width}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openMenuAt(page, path, { width, height: VIEWPORTS.PHONE.height });
      await menuSettled(page);
      const [row] = await boxes(page, '.wm-links');
      const [cv, linkedIn, summary, links, system] = await pageButtons(page);
      if (!row || !cv || !linkedIn || !summary || !links || !system) {
        throw new Error('the menu has five page buttons');
      }

      for (const [left, right] of [
        [cv, linkedIn],
        [system, links],
      ] as const) {
        expect(Math.abs(left.top - right.top), 'one row').toBeLessThan(SUBPIXEL_PX);
        expect(Math.abs(left.width - right.width), 'half each').toBeLessThan(SUBPIXEL_PX);
        expect(Math.abs(left.left - row.left), 'start of the row').toBeLessThan(SUBPIXEL_PX);
        expect(Math.abs(right.right - row.right), 'end of the row').toBeLessThan(SUBPIXEL_PX);
        expect(right.left, 'side by side').toBeGreaterThan(left.right);
      }
      expect(Math.abs(summary.width - row.width), 'a row of its own').toBeLessThan(SUBPIXEL_PX);
      expect(summary.top).toBeGreaterThan(cv.top);
      expect(system.top).toBeGreaterThan(summary.top);
      for (const { border, room } of [cv, linkedIn, summary, links, system]) {
        expect(border).toBe('solid');
        expect(room, 'room beside the label').toBeGreaterThanOrEqual(LABEL_ROOM_PX);
      }
    });
  }

  for (const width of [WIDTH.TABLET, WIDTH.DESKTOP]) {
    test(`${path} fills one row with the three page buttons at ${width}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openMenuAt(page, path, { width, height: VIEWPORTS.DESKTOP.height });
      const buttons = (await pageButtons(page)).slice(2);
      const [row] = await boxes(page, '.wm-links');
      const [summary, links, system] = buttons;
      if (!row || !summary || !links || !system) throw new Error('the menu has three page links');

      expect(
        buttons.map(({ border }) => border),
        'a border on each',
      ).toEqual(['solid', 'solid', 'solid']);
      expect(spread(buttons.map(({ top }) => top)), 'one row').toBeLessThan(SUBPIXEL_PX);
      expect(Math.abs(row.right - system.right), 'end of the row').toBeLessThan(SUBPIXEL_PX);
      expect(
        Math.abs(links.left - summary.right - (system.left - links.right)),
        'equal gaps',
      ).toBeLessThan(SUBPIXEL_PX);
      expect(
        Math.min(...buttons.map(({ room }) => room)),
        'room beside each label',
      ).toBeGreaterThanOrEqual(LABEL_ROOM_PX);
    });
  }

  for (const width of [WIDTH.TABLET, WIDTH.DESKTOP]) {
    test(`${path} starts the page buttons at the edge of the window at ${width}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openMenuAt(page, path, { width, height: VIEWPORTS.DESKTOP.height });
      await menuSettled(page);
      const [view] = await boxes(page, '.wm-view');
      const [first] = await boxes(page, '.wm-links a:nth-child(3)');

      expect(first?.left).toBeCloseTo(view?.left ?? Number.NaN, 0);
    });
  }

  test(`${path} keeps the focus ring of a name clear of the next column`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openMenuAt(page, path, VIEWPORTS.PHONE);
    const first = page.locator(`${DRAWER} .wm-item`).first();
    await page.keyboard.press('Tab');
    await first.focus();
    await expect(first).toHaveCSS('outline-style', 'solid');
    const ringEnd = await first.evaluate((node) => {
      const { outlineOffset, outlineWidth } = getComputedStyle(node);
      return (
        node.getBoundingClientRect().right + parseFloat(outlineOffset) + parseFloat(outlineWidth)
      );
    });
    const lefts = (await boxes(page, '.wm-item')).map(({ left }) => left);

    expect(Math.max(...lefts) - ringEnd).toBeGreaterThanOrEqual(RING_CLEARANCE_PX);
  });
}
