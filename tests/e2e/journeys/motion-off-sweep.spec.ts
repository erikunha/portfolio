import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion, runningAnimations } from '@/tests/e2e/_helpers/motion';
import { trackPendingRequests } from '@/tests/e2e/_helpers/pending-requests';
import { BADGE_ROUTE, PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';
import { renderEverything } from '@/tests/e2e/_helpers/words';

const SWEPT_ROUTES = [...Object.values(PUBLIC_ROUTES).flat(), BADGE_ROUTE];

test.use({ viewport: VIEWPORTS.DESKTOP });

async function endlessAnimations(page: Page): Promise<string[]> {
  const running = await runningAnimations(page);
  return running.filter((animation) => animation.endless).map((animation) => animation.name);
}

async function openRendered(page: Page, route: string): Promise<void> {
  await gotoSettled(page, route);
  await renderEverything(page);
}

test('with motion on the check finds endless animations on the home and the badge page', async ({
  page,
}) => {
  await openRendered(page, PUBLIC_ROUTES.home[0]);
  await expect.poll(() => endlessAnimations(page)).not.toEqual([]);

  await openRendered(page, BADGE_ROUTE);
  await expect.poll(() => endlessAnimations(page)).toContain('badge-pulse');
});

for (const route of SWEPT_ROUTES) {
  test(`${route} runs no endless animation with motion off`, async ({ page }) => {
    await freezeMotion(page);
    const requests = trackPendingRequests(page);
    await openRendered(page, route);
    await requests.answered();

    expect(await endlessAnimations(page)).toEqual([]);
  });
}
