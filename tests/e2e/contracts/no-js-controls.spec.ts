import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { expect, test } from '@/tests/e2e/_helpers/test';

test.use({ javaScriptEnabled: false });

const ROUTES = [
  '/',
  '/pt',
  '/cv',
  '/pt/cv',
  '/summary',
  '/pt/summary',
  '/links',
  '/links/en',
  '/privacy',
  '/pt/privacy',
  '/design-system',
  '/design-system/tokens',
  '/design-system/primitives/button',
  '/design-system/primitives/copybutton',
  '/design-system/foundations/typography',
  '/this-route-does-not-exist',
] as const;
const VIEWPORTS = [
  { width: WIDTH.DESKTOP, height: 720 },
  { width: WIDTH.PHONE_COMPACT, height: 800 },
] as const;
const SUBMIT = 'submit';

for (const route of ROUTES) {
  for (const viewport of VIEWPORTS) {
    test(`${route} at ${viewport.width}px offers no button that needs JavaScript`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(route);
      const dead = await page.evaluate((submit) => {
        return [...document.querySelectorAll('button')]
          .filter((button) => (button.getAttribute('type') ?? submit) !== submit)
          .filter((button) => !button.popoverTargetElement)
          .filter((button) => button.checkVisibility({ checkVisibilityCSS: true }))
          .map((button) => (button.getAttribute('aria-label') ?? button.textContent ?? '').trim());
      }, SUBMIT);
      expect(
        dead,
        'with scripting off a click does nothing, so the control must not be drawn',
      ).toEqual([]);
    });
  }
}

test('the menu opened without scripting offers no control that needs it', {
  tag: '@cross-browser',
}, async ({ page }) => {
  await page.goto('/');
  await page.locator('[popovertarget="section-drawer"]:visible').first().click();
  const seen = await page.evaluate(() => {
    const menu = document.getElementById('section-drawer');
    const buttons = [...(menu?.getElementsByTagName('button') ?? [])];
    return {
      open: menu?.matches(':popover-open'),
      dead: buttons.filter((button) => !button.popoverTargetElement && button.checkVisibility())
        .length,
    };
  });

  expect(seen).toEqual({ open: true, dead: 0 });
});
