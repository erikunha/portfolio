import { DS_ROUTES } from '@/app/(en)/design-system/_components/ds-nav';
import { CONTACT_FORM_SELECTOR } from '@/tests/e2e/_helpers/contact-journey';
import { openSectionMenu, waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { readPageLogAfterWindow } from '@/tests/e2e/_helpers/observe-window';
import { PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { SHELL_SELECTOR } from '@/tests/e2e/_helpers/shell';
import {
  DEFERRED_ISLAND,
  mountDeferredIslands,
  scrollThroughPage,
} from '@/tests/e2e/_helpers/surfaces';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const REPORT_ONLY_DISPOSITION = 'report';
const SCRIPT_ATTR_DIRECTIVE = 'script-src-attr';
const STYLE_ELEM_DIRECTIVE = 'style-src-elem';
const STYLE_ATTR_DIRECTIVE = 'style-src-attr';
const PROBED_DIRECTIVES: readonly string[] = [
  SCRIPT_ATTR_DIRECTIVE,
  STYLE_ELEM_DIRECTIVE,
  STYLE_ATTR_DIRECTIVE,
];
const VIOLATION_LOG = '__cspViolations';
const REPORT_OBSERVATION_WINDOW_MS = 750;
const SCREENSHOT_ROUTE = '/cv';
const LOADABLE_IMAGE = '/icon.svg';
const UNLOADABLE_IMAGE = 'data:,';
const SCREENSHOT_REPORT_GONE =
  'Playwright no longer adds a style element before a WebKit screenshot: remove this case and lesson 67';
const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const HOME_ROUTES: readonly string[] = PUBLIC_ROUTES.home;
const NOT_FOUND_ROUTES: readonly string[] = PUBLIC_ROUTES.notFound;
const HOME_ISLAND_CONTROLS = [CONTACT_FORM_SELECTOR, SHELL_SELECTOR.form] as const;
const ROUTES = [...Object.values(PUBLIC_ROUTES).flat(), ...DS_ROUTES];

interface Violation {
  disposition: string;
  effectiveDirective: string;
  blockedURI: string;
  sourceFile: string;
  sample: string;
}

async function recordViolations(page: Page): Promise<void> {
  await page.addInitScript(
    ([log]) => {
      const seen: unknown[] = [];
      Object.defineProperty(window, log, { value: seen });
      document.addEventListener('securitypolicyviolation', (event) => {
        seen.push({
          disposition: event.disposition,
          effectiveDirective: event.effectiveDirective,
          blockedURI: event.blockedURI,
          sourceFile: event.sourceFile,
          sample: event.sample,
        });
      });
    },
    [VIOLATION_LOG] as const,
  );
}

function readViolations(page: Page): Promise<Violation[]> {
  return page.evaluate((log) => {
    const seen = (window as unknown as Record<string, unknown>)[log];
    return Array.isArray(seen) ? (seen as Violation[]) : [];
  }, VIOLATION_LOG);
}

function probeReports(violations: readonly Violation[], directive: string): Violation[] {
  return violations.filter(
    (violation) =>
      violation.disposition === REPORT_ONLY_DISPOSITION &&
      violation.effectiveDirective === directive,
  );
}

async function walkLoadedPage(page: Page, isHome: boolean): Promise<void> {
  await mountDeferredIslands(page);
  if (!isHome) return;
  await expect(page.locator(DEFERRED_ISLAND)).toBeAttached();
  for (const selector of HOME_ISLAND_CONTROLS) {
    await page.locator(selector).evaluate((element) => element.scrollIntoView());
    await waitForHydration(page, selector);
  }
}

async function walkWholePage(page: Page, isHome: boolean): Promise<void> {
  await scrollThroughPage(page);
  if (!isHome) return;
  await expect(page.locator(DEFERRED_ISLAND)).toBeAttached();
  await openSectionMenu(page);
}

function addImageWithInlineHandler(page: Page, source: string): Promise<void> {
  return page.evaluate((src) => {
    const host = document.createElement('div');
    host.innerHTML = `<img src="${src}" alt="" onerror="void 0">`;
    document.body.append(host);
  }, source);
}

test.describe('csp report-only inline surface', { tag: '@cross-browser' }, () => {
  test('the probe header carries the three inline directives and the enforced one stays loose', async ({
    page,
  }) => {
    const headers = (await page.request.get('/')).headers();
    const probe = headers['content-security-policy-report-only'] ?? '';
    const enforced = headers['content-security-policy'] ?? '';
    expect(probe).toContain("script-src-attr 'none'");
    expect(probe).toContain("style-src-elem 'self'");
    expect(probe).toContain("style-src-attr 'unsafe-inline'");
    for (const directive of PROBED_DIRECTIVES) expect(enforced).not.toContain(directive);
    expect(enforced).toContain("script-src 'self' 'unsafe-inline'");
    expect(enforced).toContain("style-src 'self' 'unsafe-inline'");
  });

  for (const route of ROUTES) {
    test(`${route} raises no policy violation`, async ({ page, browserName }) => {
      await recordViolations(page);
      const response = await page.goto(route);
      expect(response?.status()).toBe(NOT_FOUND_ROUTES.includes(route) ? HTTP_NOT_FOUND : HTTP_OK);
      await expect(page.locator('#main-content')).toBeAttached();
      const walk = browserName === 'webkit' ? walkLoadedPage : walkWholePage;
      await walk(page, HOME_ROUTES.includes(route));
      const seen = await readPageLogAfterWindow<Violation>(
        page,
        VIOLATION_LOG,
        REPORT_OBSERVATION_WINDOW_MS,
      );
      expect(seen, `${route} raised a policy violation`).toEqual([]);
    });
  }

  test('negative control: an inline handler and a style element fire the probe', async ({
    page,
    browserName,
  }) => {
    const handlerReports = async () =>
      probeReports(await readViolations(page), SCRIPT_ATTR_DIRECTIVE).length;
    await recordViolations(page);
    await page.goto('/');
    await expect(page.locator('#main-content')).toBeAttached();
    expect(await readViolations(page)).toEqual([]);

    if (browserName === 'chromium') {
      await addImageWithInlineHandler(page, LOADABLE_IMAGE);
      await expect.poll(handlerReports).toBeGreaterThan(0);
    }
    const reportsBefore = await handlerReports();
    await addImageWithInlineHandler(page, UNLOADABLE_IMAGE);
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.textContent = 'body { outline-color: transparent; }';
      document.head.append(style);
      const styled = document.createElement('div');
      styled.setAttribute('style', 'color: red');
      document.body.append(styled);
    });
    await expect.poll(handlerReports).toBeGreaterThan(reportsBefore);
    await expect
      .poll(async () => probeReports(await readViolations(page), STYLE_ELEM_DIRECTIVE).length)
      .toBeGreaterThan(0);
    const violations = await readPageLogAfterWindow<Violation>(
      page,
      VIOLATION_LOG,
      REPORT_OBSERVATION_WINDOW_MS,
    );
    expect(probeReports(violations, SCRIPT_ATTR_DIRECTIVE).length).toBeGreaterThan(0);
    expect(probeReports(violations, STYLE_ELEM_DIRECTIVE).length).toBeGreaterThan(0);
    expect(probeReports(violations, STYLE_ATTR_DIRECTIVE)).toEqual([]);
  });

  test('a WebKit screenshot is reported as a style element the page does not hold', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'webkit', 'only the WebKit screenshot adds a style element');
    await recordViolations(page);
    await page.goto(SCREENSHOT_ROUTE);
    await expect(page.locator('#main-content')).toBeAttached();
    expect(
      await readPageLogAfterWindow<Violation>(page, VIOLATION_LOG, REPORT_OBSERVATION_WINDOW_MS),
    ).toEqual([]);

    await page.screenshot();

    await expect
      .poll(async () => probeReports(await readViolations(page), STYLE_ELEM_DIRECTIVE).length, {
        message: SCREENSHOT_REPORT_GONE,
      })
      .toBeGreaterThan(0);
    await expect(page.locator('style')).toHaveCount(0);
  });
});
