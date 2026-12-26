import { SITE_LOCALE } from '@/content/site-locale';
import { cutText } from '@/tests/e2e/_helpers/cut-text';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { injectCss, TEXT_SPACING_STYLE } from '@/tests/e2e/_helpers/inject-css';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { askShell, openShell } from '@/tests/e2e/_helpers/shell';
import { expect, test } from '@/tests/e2e/_helpers/test';
import { renderEverything } from '@/tests/e2e/_helpers/words';

const QUESTION = 'are you there?';
const ANSWERED_HOMES = [
  { path: PUBLIC_ROUTES.home[0], locale: SITE_LOCALE.en },
  { path: PUBLIC_ROUTES.home[1], locale: SITE_LOCALE.pt },
] as const;

for (const { path, locale } of ANSWERED_HOMES) {
  test(`${path} cuts no text at 320 with text spacing once a question is answered`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    await installMockBackend(page, { ask: 'happy', locale });
    await openShell(page, path);
    await askShell(page, QUESTION);
    await expect(page.getByTestId('footer-receipt')).toHaveCount(1);
    await injectCss(page, TEXT_SPACING_STYLE);
    await renderEverything(page);

    expect(await cutText(page)).toEqual([]);
  });
}
