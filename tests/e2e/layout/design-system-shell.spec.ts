import { DS_PAGER } from '@/app/(en)/design-system/_components/ds-nav';
import { CORE_LAPTOP_WIDTHS, horizontalOverflow, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { expect, test } from '@/tests/e2e/_helpers/test';

const MIN_TARGET_PX = 24;
const MOBILE_HEIGHT = 812;
const DESKTOP_HEIGHT = 720;

for (const width of CORE_LAPTOP_WIDTHS) {
  test(`design-system shell reflows without sideways scroll at ${width}`, async ({ page }) => {
    await page.setViewportSize({
      width,
      height: width < WIDTH.TABLET ? MOBILE_HEIGHT : DESKTOP_HEIGHT,
    });
    for (const { href } of DS_PAGER) {
      await page.goto(href);
      const overflow = await horizontalOverflow(page);
      expect(overflow, `${href} scrolls sideways at ${width}`).toBeLessThanOrEqual(0);
      const small = await page
        .locator(
          '.desktop-topbar a:visible, .desktop-topbar button:visible, .mobile-title-bar button:visible, nav.pager a:visible',
        )
        .evaluateAll(
          (nodes, min) =>
            nodes.flatMap((node) => {
              const box = node.getBoundingClientRect();
              if (box.width >= min && box.height >= min) return [];
              const label = (node.textContent ?? '').trim().slice(0, 40);
              return [
                `${node.tagName.toLowerCase()}.${node.className} "${label}" ${box.width}x${box.height}`,
              ];
            }),
          MIN_TARGET_PX,
        );
      expect(small, `${href} has targets under ${MIN_TARGET_PX}px at ${width}`).toEqual([]);
    }
  });
}

test('pager links carry previous and next accessible names', async ({ page }) => {
  await page.goto('/design-system/tokens');
  const pager = page.getByRole('navigation', { name: 'Pagination' });
  await expect(pager.getByRole('link', { name: 'Previous: Overview' })).toHaveAttribute(
    'href',
    '/design-system',
  );
  await expect(pager.getByRole('link', { name: 'Next: Components' })).toHaveAttribute(
    'href',
    '/design-system/components',
  );
});

test.describe('design system without JavaScript', () => {
  test.use({ javaScriptEnabled: false, viewport: { width: WIDTH.PHONE, height: MOBILE_HEIGHT } });

  test('a phone still reaches every design-system page from the page itself', async ({ page }) => {
    await page.goto('/design-system');
    const nav = page.getByRole('navigation', { name: 'Design system pages without scripting' });
    await expect(nav).toBeVisible();
    for (const { href } of DS_PAGER) {
      await expect(nav.locator(`a[href="${href}"]`)).toBeVisible();
    }
  });
});

test.describe('design-system skip navigation link', () => {
  test('is offered only where its target is displayed', async ({ page }) => {
    await page.setViewportSize({ width: WIDTH.TABLET_MID, height: DESKTOP_HEIGHT });
    await page.goto('/design-system');
    await expect(
      page.locator('.ds-skip-nav'),
      'below 1024px the sidebar target is display:none, so the link must not exist for keyboards',
    ).toBeHidden();
    await page.setViewportSize({ width: WIDTH.DESKTOP, height: DESKTOP_HEIGHT });
    await expect(page.locator('.ds-skip-nav')).toBeAttached();
    await expect(page.locator('#ds-nav')).toBeVisible();
  });

  test('puts the sidebar before main in the DOM and on the left at wide desktop', async ({
    page,
  }) => {
    await page.setViewportSize({ width: WIDTH.DESKTOP, height: DESKTOP_HEIGHT });
    await page.goto('/design-system');
    const sidebar = await page.locator('#ds-nav').boundingBox();
    const main = await page.locator('#main-content').boundingBox();
    expect(sidebar).not.toBeNull();
    expect(main).not.toBeNull();
    expect(sidebar?.x).toBeLessThan(main?.x ?? 0);
    const sidebarFirst = await page.evaluate(() =>
      Boolean(
        (document.querySelector('#ds-nav') as Element).compareDocumentPosition(
          document.querySelector('#main-content') as Element,
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    );
    expect(sidebarFirst, 'reading order must match the visual order').toBe(true);
  });
});
