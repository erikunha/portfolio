import { CRASH_SURFACE, type CrashSurface, crashOnce } from '@/tests/e2e/_helpers/injected-crash';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const LEAD_FACE = '.err-say-lead span';
const ACCENT_PROBE = 'var(--color-accent)';
const CRASH_PATH = '/';

const SURFACES = [
  { name: 'the route error page', crash: CRASH_SURFACE.route },
  { name: 'the global error page', crash: CRASH_SURFACE.global },
] as const;

async function open(page: Page, crash: CrashSurface) {
  await installMockBackend(page, { log: 'accept' });
  await freezeMotion(page);
  await crashOnce(page, crash);
  await page.goto(CRASH_PATH);
  await expect(page.locator(LEAD_FACE)).toBeVisible();
}

for (const { name, crash } of SURFACES) {
  test(`${name} marks the first way out with the accent fill`, async ({ page }) => {
    await open(page, crash);
    const accent = await page.evaluate((probeColor) => {
      const probe = document.createElement('span');
      probe.style.color = probeColor;
      document.body.append(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      return resolved;
    }, ACCENT_PROBE);
    const fill = await page
      .locator(LEAD_FACE)
      .evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(fill, 'the first way out stands out from the other links').toBe(accent);
  });
}
