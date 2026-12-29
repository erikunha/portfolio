import { serverErrorPage } from '@/content/server-error-page';
import { SITE_LOCALE } from '@/content/site-locale';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HOME = '/';
const PAGE_DATA = 'self.__next_f.push([1,';

function cutInsidePageData(html: string): string {
  const pushes = html.split(PAGE_DATA);
  const kept = pushes.slice(0, Math.floor(pushes.length / 2) + 1).join(PAGE_DATA);
  return kept.slice(0, kept.lastIndexOf('</script>'));
}

test.describe('a document whose data stops halfway', { tag: '@cross-browser' }, () => {
  test('one press of retry brings the whole page back', async ({ page }) => {
    await installMockBackend(page, { log: 'accept' });
    await freezeMotion(page);
    const whole = await page.request.get(HOME);
    const body = cutInsidePageData(await whole.text());
    await page.route(
      (url) => url.pathname === HOME,
      (route) => route.fulfill({ response: whole, body }),
      { times: 1 },
    );

    await page.goto(HOME);
    const { title } = serverErrorPage[SITE_LOCALE.en];
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Erik Cunha' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: title })).toHaveCount(0);
    await drainRoutes(page);
  });
});
