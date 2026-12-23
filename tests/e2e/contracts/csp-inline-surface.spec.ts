import { DS_ROUTES } from '@/app/(en)/design-system/_components/ds-nav';
import { openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { readPageLogAfterWindow } from '@/tests/e2e/_helpers/observe-window';
import { scrollThroughPage } from '@/tests/e2e/_helpers/surfaces';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

/**
 * Phase 1 of the granular inline CSP: the report-only probe states
 * `script-src-attr 'none'`, `style-src-elem 'self'` and
 * `style-src-attr 'unsafe-inline'`. The enforced policy allows all three, so a
 * violation here is a report, never a block. The walk proves the current site
 * raises none for the probed directives; the negative control proves the probe
 * is live and the walk could see one.
 */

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
const HOME_ROUTES = ['/', '/pt'] as const;
const READING_AND_LINK_ROUTES = [
  '/cv',
  '/pt/cv',
  '/summary',
  '/pt/summary',
  '/links',
  '/links/en',
] as const;
const NOT_FOUND_ROUTES = ['/this-route-does-not-exist', '/pt/this-route-does-not-exist'] as const;
const ROUTES = [
  ...HOME_ROUTES,
  ...READING_AND_LINK_ROUTES,
  ...NOT_FOUND_ROUTES,
  ...DS_ROUTES,
] as const;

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

test.describe('csp report-only inline surface', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Report-only events are read in Chromium',
  );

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
    test(`${route} raises no inline handler, style element or style attribute report`, async ({
      page,
    }) => {
      await recordViolations(page);
      await page.goto(route);
      await expect(page.locator('#main-content')).toBeAttached();
      await scrollThroughPage(page);
      if ((HOME_ROUTES as readonly string[]).includes(route)) await openSectionMenu(page);
      const seen = await readPageLogAfterWindow<Violation>(
        page,
        VIOLATION_LOG,
        REPORT_OBSERVATION_WINDOW_MS,
      );
      const probed = seen.filter((violation) =>
        PROBED_DIRECTIVES.includes(violation.effectiveDirective),
      );
      expect(probed, `${route} would break once the probe is enforced`).toEqual([]);
    });
  }

  test('negative control: an inline handler and a style element fire the probe', async ({
    page,
  }) => {
    await recordViolations(page);
    await page.goto('/');
    await expect(page.locator('#main-content')).toBeAttached();
    expect(await readViolations(page)).toEqual([]);

    await page.evaluate(() => {
      const host = document.createElement('div');
      host.innerHTML = '<img src="/icon.svg" alt="" onerror="void 0">';
      document.body.append(host);
      const style = document.createElement('style');
      style.textContent = 'body { outline-color: transparent; }';
      document.head.append(style);
      const styled = document.createElement('div');
      styled.setAttribute('style', 'color: red');
      document.body.append(styled);
    });
    for (const directive of [SCRIPT_ATTR_DIRECTIVE, STYLE_ELEM_DIRECTIVE]) {
      await expect
        .poll(async () => probeReports(await readViolations(page), directive).length)
        .toBeGreaterThan(0);
    }
    const violations = await readPageLogAfterWindow<Violation>(
      page,
      VIOLATION_LOG,
      REPORT_OBSERVATION_WINDOW_MS,
    );
    expect(probeReports(violations, SCRIPT_ATTR_DIRECTIVE).length).toBeGreaterThan(0);
    expect(probeReports(violations, STYLE_ELEM_DIRECTIVE).length).toBeGreaterThan(0);
    expect(probeReports(violations, STYLE_ATTR_DIRECTIVE)).toEqual([]);
  });
});
