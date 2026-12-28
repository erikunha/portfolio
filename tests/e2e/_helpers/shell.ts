import { expect, type Locator, type Page } from '@playwright/test';
import { SHELL_LIMITS, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { RECEIPT_VIEW } from '@/features/ask/ui/InteractiveShell/receipt-view';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { waitForHydration } from './hydration';

export const SHELL_SELECTOR = {
  input: '[data-testid="shell-form"] input',
  form: '[data-testid="shell-form"]',
  feed: '[role="log"]',
  output: '[role="log"] [data-kind="output"]',
  info: '[role="log"] [data-kind="info"]',
  error: '[role="log"] [data-kind="error"]',
  hint: '[role="log"] [data-kind="hint"]',
  receipt: '[data-testid="shell-receipt"]',
  receiptMessage: '[data-testid="shell-receipt-message"]',
  stopPill: '.shell-stop-pill',
  loading: '[data-testid="shell-line-loading"]',
  caret: '.shell-caret',
  section: '#sec-shell',
} as const;

export function shellCopy(locale: SiteLocale = SITE_LOCALE.en) {
  return { ui: shellUi[locale], states: shellStates[locale] };
}

export async function openShell(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await scrollToCenter(page.getByTestId('shell-form'));
  await waitForHydration(page, SHELL_SELECTOR.form);
}

export async function askShell(page: Page, question: string): Promise<void> {
  await page.locator(SHELL_SELECTOR.input).fill(question);
  await page.keyboard.press('Enter');
}

export async function askForReceipt(page: Page, question: string): Promise<void> {
  await askShell(page, question);
  await expect(page.locator(SHELL_SELECTOR.receipt)).toHaveCount(1);
  await expect(page.locator(SHELL_SELECTOR.caret)).toHaveCount(0);
}

const CONFIRM_POLL_MS = 50;

export async function waitForConfirmArmed(page: Page): Promise<void> {
  await expect(
    page.locator(SHELL_SELECTOR.receipt),
    'the click that asks to forget must open the confirm prompt before it can arm',
  ).toHaveAttribute('data-state', RECEIPT_VIEW.Confirm);
  const promptSeenAt = await page.evaluate(() => Date.now());
  await page.waitForFunction(
    ([since, armMs]) => Date.now() - (since as number) >= (armMs as number),
    [promptSeenAt, SHELL_LIMITS.confirmArmMs] as const,
    { polling: CONFIRM_POLL_MS },
  );
}

export function stopButton(page: Page, locale: SiteLocale = SITE_LOCALE.en): Locator {
  return page.getByRole('button', { name: shellUi[locale].stopLabel });
}
