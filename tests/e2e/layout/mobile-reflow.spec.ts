import { VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Locator, test } from '@/tests/e2e/_helpers/test';

const MOBILE = VIEWPORTS.PHONE;
const DESKTOP = VIEWPORTS.DESKTOP;
const EDGE_TOLERANCE_PX = 1;

interface Group {
  name: string;
  path: string;
  container: string;
  stacksAtDesktop?: boolean;
}

const GROUPS: Group[] = [
  { name: 'links CTA buttons', path: '/links', container: '[data-testid="links-channel-actions"]' },
  { name: 'cv actions', path: '/cv', container: '.reading-actions' },
  {
    name: 'cv row',
    path: '/cv',
    container: '.reading-rows li',
    stacksAtDesktop: true,
  },
  { name: 'summary actions', path: '/summary', container: '.reading-actions' },
];

interface Box {
  left: number;
  width: number;
}

async function measure(container: Locator): Promise<{ inner: number; children: Box[] }> {
  return container.first().evaluate((node) => {
    const style = getComputedStyle(node);
    const px = (value: string) => Number.parseFloat(value) || 0;
    const rect = node.getBoundingClientRect();
    const inner =
      rect.width -
      px(style.paddingLeft) -
      px(style.paddingRight) -
      px(style.borderLeftWidth) -
      px(style.borderRightWidth);
    const children = Array.from(node.children).map((child) => {
      const box = child.getBoundingClientRect();
      return { left: box.left, width: box.width };
    });
    return { inner, children };
  });
}

test.describe('mobile reflow: side-by-side groups stack below the tablet breakpoint', {
  tag: '@cross-browser',
}, () => {
  for (const group of GROUPS) {
    test(`${group.name} is one full-width column at 390`, async ({ page }) => {
      await page.setViewportSize(MOBILE);
      await page.goto(group.path);
      const container = page.locator(group.container);
      await expect(container.first()).toBeVisible();
      const { inner, children } = await measure(container);
      const [first] = children;
      expect(first).toBeDefined();
      for (const child of children) {
        expect(Math.abs(child.left - (first?.left ?? 0))).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
        expect(child.width).toBeGreaterThanOrEqual(inner - EDGE_TOLERANCE_PX);
      }
    });

    test(`${group.name} ${group.stacksAtDesktop ? 'stays one column' : 'keeps children side by side'} at 1280`, async ({
      page,
    }) => {
      await page.setViewportSize(DESKTOP);
      await page.goto(group.path);
      const container = page.locator(group.container);
      await expect(container.first()).toBeVisible();
      const { children } = await measure(container);
      expect(children.length).toBeGreaterThan(1);
      const lefts = new Set(children.map((child) => Math.round(child.left)));
      if (group.stacksAtDesktop) {
        expect(lefts.size, 'a label above its value shares one left edge').toBe(1);
        return;
      }
      expect(lefts.size).toBeGreaterThan(1);
    });
  }
});

for (const path of ['/', '/pt']) {
  test(`dock items keep one height and one-line labels at 320 (${path})`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    await page.goto(path);
    const items = page.locator('.dock > a, .dock > button');
    const heights = await items.evaluateAll((nodes) =>
      nodes.map((item) => Math.round(item.getBoundingClientRect().height)),
    );
    expect(heights.length).toBeGreaterThan(1);
    expect(new Set(heights).size, `dock item heights ${heights.join(',')}`).toBe(1);
    const lineCounts = await items.evaluateAll((nodes) =>
      nodes.map((node) => {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        let lines = 0;
        let textNode = walker.nextNode();
        while (textNode) {
          if ((textNode.textContent ?? '').trim()) {
            range.selectNodeContents(textNode);
            lines += Array.from(range.getClientRects()).length;
          }
          textNode = walker.nextNode();
        }
        range.detach();
        return lines;
      }),
    );
    expect(
      lineCounts,
      `dock labels must render on one line, got line counts ${lineCounts.join(',')}`,
    ).toEqual(lineCounts.map(() => 1));
  });
}

for (const path of ['/privacy', '/pt/privacy']) {
  test(`${path} has no sideways scroll at 320`, { tag: '@cross-browser' }, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    await gotoSettled(page, path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test('the contact submit button spans its row below 768 and keeps its size at 1280', {
  tag: '@cross-browser',
}, async ({ page }) => {
  const rowGap = async () =>
    page.locator('.contact-send').evaluate((button) => {
      const row = button.closest('.contact-submit-row')?.getBoundingClientRect();
      return row ? Math.round(row.width - button.getBoundingClientRect().width) : Number.NaN;
    });
  await page.setViewportSize(MOBILE);
  await gotoSettled(page, '/');
  await expect
    .poll(rowGap, { message: 'free space beside the button on a phone' })
    .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
  await page.setViewportSize(DESKTOP);
  await expect
    .poll(rowGap, { message: 'the desktop button keeps its natural width' })
    .toBeGreaterThan(EDGE_TOLERANCE_PX);
});

for (const bar of ['.shell-chrome', '.contact-chrome']) {
  test(`${bar} keeps the window dots left and centres its labels at 375`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await page.setViewportSize({ width: WIDTH.PHONE_COMPACT, height: 812 });
    await gotoSettled(page, '/');
    const chrome = page.locator(bar).first();
    await scrollToCenter(chrome);
    const layout = await chrome.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const padding = Number.parseFloat(getComputedStyle(element).paddingLeft);
      const [dots, ...labels] = [...element.children]
        .map((child) => child.getBoundingClientRect())
        .filter((rect) => rect.width > 0);
      const centre = (box.left + box.right) / 2;
      return {
        dotsOffset: (dots?.left ?? 0) - (box.left + padding),
        labelOffsets: labels.map((label) => Math.abs((label.left + label.right) / 2 - centre)),
      };
    });
    expect(layout.dotsOffset, 'the close/minimise/zoom dots stay at the left edge').toBeLessThan(2);
    for (const offset of layout.labelOffsets) {
      expect(offset, 'a wrapped label sits on the centre axis, not stranded right').toBeLessThan(3);
    }
  });
}
