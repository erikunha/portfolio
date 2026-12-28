import { expectStableFor } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HYDRATION_DELAY_MS = 2000;
const SHELL_FORM_SELECTOR = '[data-testid="shell-form"]';
const SHELL_INPUT_SELECTOR = '[aria-label="shell command"]';
const TYPED_COMMAND = 'help me';

test.describe('shell input before it hydrates', () => {
  test('a command typed while the scripts load survives hydration and runs', async ({ page }) => {
    await installMockBackend(page, { ask: 'happy', log: 'accept' });
    await page.route('**/_next/static/chunks/**/*.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, HYDRATION_DELAY_MS));
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'commit' });
    const input = page.locator(SHELL_INPUT_SELECTOR);
    await input.waitFor({ state: 'attached' });
    await scrollToCenter(input);
    await input.pressSequentially(TYPED_COMMAND);
    await waitForHydration(page, SHELL_FORM_SELECTOR);

    await expect(input, 'the command typed before hydration is still in the input').toHaveValue(
      TYPED_COMMAND,
    );
    await input.press('Enter');
    await expect(page.getByRole('log').first()).toContainText(TYPED_COMMAND);
    await expect(input).toHaveValue('');
  });

  test('Enter pressed before hydration neither navigates nor leaks the command, and runs once after', async ({
    page,
  }) => {
    await installMockBackend(page, { ask: 'happy', log: 'accept' });
    await page.route('**/_next/static/chunks/**/*.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, HYDRATION_DELAY_MS));
      await route.continue();
    });
    await page.goto('/', { waitUntil: 'commit' });
    const input = page.locator(SHELL_INPUT_SELECTOR);
    await input.waitFor({ state: 'attached' });
    await scrollToCenter(input);
    const entryUrl = page.url();
    await input.pressSequentially(TYPED_COMMAND);
    await input.press('Enter');
    await expectStableFor(async () => page.url());
    expect(
      page.url(),
      'a native form submit before hydration navigates to /?command=... and loses the command',
    ).toBe(entryUrl);
    await waitForHydration(page, SHELL_FORM_SELECTOR);

    const log = page.getByRole('log').first();
    await expect(log, 'the queued submit replays once the shell hydrates').toContainText(
      TYPED_COMMAND,
    );
    await expect(input).toHaveValue('');
    expect(page.url()).toBe(entryUrl);
    expect(await log.locator('[data-kind="prompt"]').count()).toBe(1);
  });
});
