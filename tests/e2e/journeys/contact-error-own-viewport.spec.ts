import { contactCopy } from '@/content/contact-copy';
import { CONTACT_FORM_SELECTOR } from '@/tests/e2e/_helpers/contact-journey';
import { gotoHydrated } from '@/tests/e2e/_helpers/hydration';
import { expect, test } from '@/tests/e2e/_helpers/test';

const REQUIRED_FIELD_COUNT = 3;

test.describe('the contact error summary at the profile viewport', {
  tag: '@cross-browser',
}, () => {
  test('lists the three empty fields and draws no outline around itself', async ({ page }) => {
    await gotoHydrated(page, '/#sec-contact', CONTACT_FORM_SELECTOR);
    const form = page.locator(CONTACT_FORM_SELECTOR);
    await form.getByRole('button', { name: contactCopy.en.form.submit, exact: true }).focus();
    await page.keyboard.press('Enter');

    const summary = form.getByRole('alert');
    await expect(summary, 'the outline is read on the focused summary').toBeFocused();
    await expect(summary.getByRole('link')).toHaveCount(REQUIRED_FIELD_COUNT);
    await expect(summary).toHaveCSS('outline-style', 'none');
  });
});
