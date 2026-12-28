import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { installMockBackend, type MockState } from '@/tests/e2e/_helpers/mock-backend';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { revealDeferredContent } from '@/tests/e2e/_helpers/snapshot';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const FORM_SELECTOR = '[data-testid="contact-form"]';

async function setupContactPage(page: Page, state: MockState): Promise<void> {
  await installMockBackend(page, state);
  await page.goto('/');
  await revealDeferredContent(page);
  await scrollToCenter(page.locator('#sec-contact'));
  await page.waitForSelector(FORM_SELECTOR, { state: 'visible' });
  await waitForHydration(page, FORM_SELECTOR);
}

async function fillValidForm(page: Page): Promise<void> {
  await page.locator('[data-testid="contact-form"] input[autocomplete="name"]').fill('Test User');
  await page.locator('[data-testid="contact-form"] input[type="email"]').fill('test@example.com');
  await page
    .locator('[data-testid="contact-form"] textarea')
    .fill('Hello, this is a test message long enough.');
}

test.describe('contact form', () => {
  test('2: validation: blank submit shows an error summary with field links', async ({ page }) => {
    await setupContactPage(page, { contact: 'happy', log: 'accept' });
    await page.locator('[data-testid="contact-form"] button[type="submit"]').click();

    await expect(page.locator('[data-testid="contact-form"]')).toBeVisible();
    const summary = page
      .locator('[data-testid="contact-form"]')
      .getByRole('alert', { name: '! 3 fields need fixing:' });
    await expect(summary).toBeVisible();
    await expect(summary.getByRole('link')).toHaveText(['name', 'email', 'message']);
    for (const field of ['name', 'email', 'message']) {
      const input = page.locator(`[data-testid="contact-form"] [name="${field}"]`);
      const fieldId = await input.getAttribute('id');
      await expect(summary.getByRole('link', { name: field, exact: true })).toHaveAttribute(
        'href',
        `#${fieldId}`,
      );
      await expect(input).toHaveAttribute('aria-invalid', 'true');
    }
  });

  test('4: server-error: 502 response renders graceful error UI, no crash', async ({ page }) => {
    await setupContactPage(page, { contact: 'server-error', log: 'accept' });
    await fillValidForm(page);

    await page.locator('[data-testid="contact-form"] button[type="submit"]').click();

    await expect(page.locator('[data-testid="contact-form"]')).toBeVisible();
    await expect(page.locator('[data-testid="contact-success"]')).toHaveCount(0);
    const errorEl = page.locator('[data-testid="contact-form"]').getByRole('alert');
    await expect(errorEl).toBeVisible({ timeout: 5_000 });
    await expect(errorEl).toContainText('could not confirm your message was sent');
    await expect(errorEl).not.toContainText('internal server error');

    await expect(
      page.locator('[data-testid="contact-form"] button[type="submit"]'),
    ).toHaveAttribute('aria-disabled', 'false');
  });
});
