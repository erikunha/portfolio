import {
  horizontalOverflow,
  VIEWPORTS,
  waitForFocusedToSettle,
} from '@/tests/e2e/_helpers/geometry';
import { MENU_TRIGGER } from '@/tests/e2e/_helpers/hydration';
import { injectCss, TEXT_SPACING_STYLE } from '@/tests/e2e/_helpers/inject-css';
import { PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';
import { renderEverything } from '@/tests/e2e/_helpers/words';

const ZOOM_VIEWPORTS = [VIEWPORTS.ZOOM_200_SMALL, VIEWPORTS.ZOOM_200];
const SWEPT_ROUTES = Object.values(PUBLIC_ROUTES).flat();
const CONTROL_ROUTE = PUBLIC_ROUTES.home[0];
const MAX_TAB_STOPS = 300;
const REPORTED_TEXT_CHARS = 40;
const WIDE_BLOCK_CSS = 'main::after { content: ""; display: block; width: 2000px; height: 1px; }';
const COVER_CSS =
  'body::after { content: ""; position: fixed; inset: 0 0 auto 0; height: 100vh; z-index: 2147483647; background: black; }';

async function restartKeyboardWalk(page: Page): Promise<void> {
  await page.evaluate(() => {
    delete (window as unknown as { visitedFocus?: WeakSet<Element> }).visitedFocus;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const start = document.createElement('span');
    start.tabIndex = -1;
    document.body.prepend(start);
    start.focus({ preventScroll: true });
    start.remove();
  });
}

function visitFocused(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const node = document.activeElement;
    const store = window as unknown as { visitedFocus?: WeakSet<Element> };
    store.visitedFocus ??= new WeakSet();
    if (!node || node === document.body || store.visitedFocus.has(node)) return false;
    store.visitedFocus.add(node);
    return true;
  });
}

function coveredFocusLabel(page: Page): Promise<string | null> {
  return page.evaluate((textChars) => {
    const node = document.activeElement as HTMLElement;
    const box = node.getBoundingClientRect();
    const points = [
      [box.left + box.width / 2, box.top + box.height / 2],
      [box.left + 1, box.top + 1],
      [box.right - 1, box.top + 1],
      [box.left + 1, box.bottom - 1],
      [box.right - 1, box.bottom - 1],
    ] as const;
    const uncovered = points.some(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      if (!hit) return false;
      if (node === hit || node.contains(hit)) return true;
      if (hit !== document.body && hit !== document.documentElement && hit.contains(node)) {
        return true;
      }
      return hit.closest('label')?.control === node;
    });
    if (uncovered) return null;
    const text = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim();
    const classes = [...node.classList].map((name) => `.${name}`).join('');
    return `${node.localName}${classes} "${text.slice(0, textChars)}"`;
  }, REPORTED_TEXT_CHARS);
}

async function coveredFocusTargets(
  page: Page,
  enough = Number.POSITIVE_INFINITY,
): Promise<string[]> {
  await restartKeyboardWalk(page);
  const tab = page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
  const covered: string[] = [];
  for (let stops = 0; stops < MAX_TAB_STOPS; stops += 1) {
    await page.keyboard.press(tab);
    if (!(await visitFocused(page))) {
      expect(stops, 'the keyboard walk must reach at least one control').toBeGreaterThan(0);
      return covered;
    }
    await waitForFocusedToSettle(page);
    const label = await coveredFocusLabel(page);
    if (label) covered.push(label);
    if (covered.length >= enough) return covered;
  }
  throw new Error(`the keyboard walk did not end within ${MAX_TAB_STOPS} stops`);
}

async function openRendered(page: Page, route: string): Promise<void> {
  await gotoSettled(page, route);
  await renderEverything(page);
}

test('the overflow check reports a block wider than the page', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.ZOOM_200_SMALL);
  await openRendered(page, CONTROL_ROUTE);
  await injectCss(page, WIDE_BLOCK_CSS);

  expect(await horizontalOverflow(page)).not.toEqual([]);
});

test('the focus check reports a control hidden under a fixed layer', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.ZOOM_200_SMALL);
  await openRendered(page, CONTROL_ROUTE);
  await injectCss(page, COVER_CSS);

  expect(await coveredFocusTargets(page, 1)).not.toEqual([]);
});

for (const route of SWEPT_ROUTES) {
  test(`${route} fits 320 with WCAG 1.4.12 text spacing and stays usable at 200% zoom`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    await gotoSettled(page, route);
    const removeSpacing = await injectCss(page, TEXT_SPACING_STYLE);
    await renderEverything(page);
    expect
      .soft(await horizontalOverflow(page), 'sideways scroll at 320 with text spacing')
      .toEqual([]);
    await removeSpacing();

    for (const viewport of ZOOM_VIEWPORTS) {
      const size = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await renderEverything(page);

      expect.soft(await horizontalOverflow(page), `sideways scroll at ${size}`).toEqual([]);
      await expect
        .soft(page.locator(`${MENU_TRIGGER}:visible`), `menu button at ${size}`)
        .toHaveCount(1);
      expect.soft(await coveredFocusTargets(page), `covered focus at ${size}`).toEqual([]);
    }
  });
}
