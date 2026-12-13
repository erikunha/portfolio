import { contactCopy } from '@/content/contact-copy';
import { auditScope } from './_helpers/axe-profile';
import { CONTACT_FORM_SELECTOR, VISITOR } from './_helpers/contact-journey';
import { VIEWPORTS } from './_helpers/geometry';
import { waitForHydration } from './_helpers/hydration';
import { installMockBackend } from './_helpers/mock-backend';
import { freezeMotion } from './_helpers/motion';
import { expect, type Page, test } from './_helpers/test';

const { DESKTOP, PHONE } = VIEWPORTS;
const ISLAND_READY_TIMEOUT_MS = 20_000;
const REQUIRED_FIELDS = ['name', 'email', 'message'] as const;
const COPY = contactCopy.en;
const SUBMIT = { name: COPY.form.submit, exact: true } as const;
const AUDITED_BY_THE_FULL_PROFILE = [
  'autocomplete-valid',
  'aria-valid-attr-value',
  'button-name',
  'color-contrast',
  'label',
  'link-name',
  'target-size',
];
const TABS_TO_DISMISS_AT_MOST = 3;
const WEBKIT_SKIPS_LINKS_IN_TAB_ORDER =
  'WebKit on macOS leaves links and buttons out of the Tab order unless the system asks for it';
const STATES = [
  { name: 'desktop', size: DESKTOP },
  { name: '390', size: PHONE },
] as const;

// These checks audit the form and its focus order, not paint cost: one device pixel per CSS pixel
// and frozen motion keep software-rendered WebKit inside the test timeout.
test.use({ deviceScaleFactor: 1 });

test.beforeEach(({ page }) => freezeMotion(page));

async function openForm(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto('/');
  await page.locator('#sec-contact').scrollIntoViewIfNeeded();
  const form = page.locator(CONTACT_FORM_SELECTOR);
  await expect(form).toBeVisible({ timeout: ISLAND_READY_TIMEOUT_MS });
  await waitForHydration(page, CONTACT_FORM_SELECTOR);
  return form;
}

async function submitWithTheKeyboard(page: Page) {
  const form = page.locator(CONTACT_FORM_SELECTOR);
  await form.getByRole('button', SUBMIT).focus();
  await page.keyboard.press('Enter');
}

for (const { name, size } of STATES) {
  test.describe(`the contact form error state at ${name}`, { tag: '@cross-browser' }, () => {
    test('is audited by the full profile, and an invalid autocomplete is caught', async ({
      page,
    }) => {
      const form = await openForm(page, size);
      await submitWithTheKeyboard(page);
      await expect(form.getByRole('alert')).toBeVisible();

      const audited = await auditScope(page, CONTACT_FORM_SELECTOR);
      expect(audited.violations).toEqual([]);
      expect(audited.applicableRules).toEqual(expect.arrayContaining(AUDITED_BY_THE_FULL_PROFILE));

      await form.getByLabel('$ email:').evaluate((field) => {
        field.setAttribute('autocomplete', 'electronic-mail');
      });
      const mutated = await auditScope(page, CONTACT_FORM_SELECTOR);
      expect(mutated.violations.map((violation) => violation.id)).toEqual(['autocomplete-valid']);
    });

    test('moves focus to the alert and from its links to the field, with the keyboard alone', async ({
      page,
    }) => {
      const form = await openForm(page, size);
      await submitWithTheKeyboard(page);

      const alert = form.getByRole('alert');
      await expect(alert, 'the alert takes focus when the send is refused').toBeFocused();
      await expect(form.locator('[aria-invalid="true"]')).toHaveCount(REQUIRED_FIELDS.length);
      const links = alert.getByRole('link');
      await expect(links).toHaveText(REQUIRED_FIELDS.map((field) => COPY.form.fieldLabels[field]));

      await links.first().focus();
      await page.keyboard.press('Enter');
      await expect(
        form.locator('input[name="name"]'),
        'Enter on the first link focuses the field it names',
      ).toBeFocused();
    });

    test('puts the first link of the alert next in the Tab order', async ({
      page,
      browserName,
    }) => {
      test.skip(browserName === 'webkit', WEBKIT_SKIPS_LINKS_IN_TAB_ORDER);
      const form = await openForm(page, size);
      await submitWithTheKeyboard(page);
      await expect(form.getByRole('alert')).toBeFocused();

      await page.keyboard.press('Tab');
      await expect(form.getByRole('alert').getByRole('link').first()).toBeFocused();
    });
  });
}

test.describe('the queued notice', { tag: '@cross-browser' }, () => {
  test('is announced as a status, takes focus, and its dismiss button works from the keyboard', async ({
    page,
  }) => {
    await installMockBackend(page, { contact: 'queued', log: 'accept' });
    const form = await openForm(page, DESKTOP);
    await form.getByLabel('$ name:').fill(VISITOR.name);
    await form.getByLabel('$ email:').fill(VISITOR.email);
    await form.getByLabel('$ message:').fill(VISITOR.message);
    await submitWithTheKeyboard(page);

    const queued = page.getByRole('status').filter({ hasText: COPY.queued.title });
    await expect(queued, 'the queued notice is a status region').toHaveCount(1);
    await expect(queued).toBeFocused();
    await queued.getByRole('button', { name: COPY.dismiss.aria }).focus();
    await page.keyboard.press('Enter');
    await expect(form.locator('textarea[name="message"]')).toBeFocused();
  });

  test('puts the dismiss button within reach of Tab', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', WEBKIT_SKIPS_LINKS_IN_TAB_ORDER);
    await installMockBackend(page, { contact: 'queued', log: 'accept' });
    const form = await openForm(page, DESKTOP);
    await form.getByLabel('$ name:').fill(VISITOR.name);
    await form.getByLabel('$ email:').fill(VISITOR.email);
    await form.getByLabel('$ message:').fill(VISITOR.message);
    await submitWithTheKeyboard(page);
    const queued = page.getByRole('status').filter({ hasText: COPY.queued.title });
    await expect(queued).toBeFocused();

    const dismiss = queued.getByRole('button', { name: COPY.dismiss.aria });
    for (let presses = 0; presses < TABS_TO_DISMISS_AT_MOST; presses++) {
      if (await dismiss.evaluate((node) => node === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(dismiss).toBeFocused();
  });
});
