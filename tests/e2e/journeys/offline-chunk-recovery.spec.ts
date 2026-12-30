import type { Browser, Request } from '@playwright/test';
import { offlineNotice } from '@/content/offline';
import { profile } from '@/content/profile';
import { SITE_LOCALE } from '@/content/site-locale';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { withContext } from '@/tests/e2e/_helpers/manual-context';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, test } from '@/tests/e2e/_helpers/test';

const CONTACT_CHUNK_MARKER = 'contact-send';
const CHUNK_PATH = '/_next/static/chunks/';
const JAVASCRIPT_EXTENSION = '.js';
const SCRIPT_RESOURCE = 'script';
const HOME_PATH = '/';
const CONTACT_SECTION = '#sec-contact';
const CONTACT_FORM = '[data-testid="contact-form"]';
const ENGLISH_NOTICE = offlineNotice[SITE_LOCALE.en];

async function discoverContactScript(browser: Browser, homeUrl: URL): Promise<string> {
  return test.step(`discover the contact script from ${homeUrl.origin}`, () =>
    withContext(browser, { serviceWorkers: 'block' }, async (context) => {
      await context.route(
        (url) => url.origin !== homeUrl.origin,
        (route) => route.abort(),
      );
      const discovery = await context.newPage();
      const contactScript = discovery.waitForResponse(async (response) => {
        const url = new URL(response.url());
        if (
          url.origin !== homeUrl.origin ||
          !url.pathname.startsWith(CHUNK_PATH) ||
          !url.pathname.endsWith(JAVASCRIPT_EXTENSION) ||
          response.request().resourceType() !== SCRIPT_RESOURCE ||
          !response.ok()
        ) {
          return false;
        }
        return (await response.text()).includes(CONTACT_CHUNK_MARKER);
      });
      const openContact = async () => {
        await discovery.goto(homeUrl.href, { waitUntil: 'domcontentloaded' });
        await scrollToCenter(discovery.locator(CONTACT_SECTION));
      };
      const [response] = await Promise.all([contactScript, openContact()]);
      return response.url();
    }));
}

test('keeps the original home page when the contact script fails offline', {
  tag: '@cross-browser',
}, async ({ baseURL, browser, context, page }) => {
  if (!baseURL) throw new Error('Set the base URL to discover the contact script');
  const homeUrl = new URL(HOME_PATH, baseURL);
  const contactScriptUrl = await discoverContactScript(browser, homeUrl);
  await context.route(
    (url) => url.origin !== homeUrl.origin,
    (route) => route.abort(),
  );
  const routedScriptUrls = new Set<string>();
  const heldScript = Promise.withResolvers<Request>();
  const releaseScript = Promise.withResolvers<void>();
  await page.route(
    (url) => url.href === contactScriptUrl,
    async (route) => {
      const request = route.request();
      routedScriptUrls.add(request.url());
      heldScript.resolve(request);
      await releaseScript.promise;
      return route.continue();
    },
  );

  const documents: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      documents.push(request.url());
    }
  });

  try {
    await page.goto(homeUrl.href, { waitUntil: 'domcontentloaded' });
    const home = page.url();
    const heading = page.getByRole('heading', { level: 1, name: profile.displayName });
    await expect(heading).toBeVisible();
    const originalHeading = await heading.elementHandle();
    const contact = page.locator(CONTACT_SECTION);
    await scrollToCenter(contact);
    const script = await heldScript.promise;
    expect(script.resourceType()).toBe(SCRIPT_RESOURCE);

    await context.setOffline(true);
    const notice = page.getByRole('status').filter({ hasText: ENGLISH_NOTICE.message });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(ENGLISH_NOTICE.badge);
    const scriptFailed = page.waitForEvent('requestfailed', (request) => request === script);
    releaseScript.resolve();

    try {
      await scriptFailed;
      await expect(contact.getByRole('alert')).toHaveCount(0);
      await expect(contact.locator(CONTACT_FORM)).toBeVisible();
      await expect(notice).toBeVisible();
      await expect(heading).toBeVisible();
      expect(await originalHeading.evaluate((element) => element.isConnected)).toBe(true);

      await context.setOffline(false);
      await expect(notice).toHaveCount(0);
      await waitForHydration(page, CONTACT_FORM);
      await expect(heading).toBeVisible();
      expect(await originalHeading.evaluate((element) => element.isConnected)).toBe(true);
    } finally {
      expect(documents, 'offline recovery and reconnect must not request another document').toEqual(
        [home],
      );
    }
  } finally {
    releaseScript.resolve();
    await context.setOffline(false);
    await drainRoutes(page);
  }

  expect(
    [...routedScriptUrls],
    'only the contact script reaches the offline route handler',
  ).toEqual([contactScriptUrl]);
});
