import { fillShellState, shellStates } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';
import { MS_PER_SECOND } from '@/lib/time/time';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const SHELL_INPUT = '[data-testid="shell-form"] input';
const SHELL_FORM = '[data-testid="shell-form"]';
const IDLE_MS = 15_000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ANSWER_B = 'answerbmark';
const REQUEST_ID_B = '0b9d11e4-7c2a-4f6e-8e0d-2a6b9f3c1d55';
const SHELL_OUTPUT = '[role="log"] [data-kind="output"]';
const RETRY_CASES = [
  { locale: SITE_LOCALE.en, path: '/', question: 'slow one' },
  { locale: SITE_LOCALE.pt, path: '/pt', question: 'pergunta lenta' },
] as const satisfies readonly { locale: SiteLocale; path: string; question: string }[];

type AskPost = {
  body: { question?: string; locale?: string; conversationId?: string };
  localeHeader: string | undefined;
};

async function openShell(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await waitForHydration(page, SHELL_FORM);
}

async function ask(page: Page, question: string): Promise<void> {
  await page.locator(SHELL_INPUT).first().fill(question);
  await page.keyboard.press('Enter');
}

test.describe('shell failure and wait states', () => {
  test('Escape in the shell stops a pending answer', async ({ page }) => {
    await page.route('**/api/ask', () => new Promise(() => undefined));
    await openShell(page);
    await ask(page, 'take your time');
    await expect(page.locator('[data-testid="shell-line-loading"]')).toContainText('[ thinking');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-kind="info"]').last()).toContainText('stopped before');
  });

  for (const { locale, path, question } of RETRY_CASES) {
    test(`a silent model times out after 15s, the retry resends the same question and shows its answer once (${locale})`, async ({
      page,
    }) => {
      const states = shellStates[locale];
      const posts: AskPost[] = [];
      await page.route('**/api/ask', async (route) => {
        const request = route.request();
        posts.push({
          body: request.postDataJSON() as AskPost['body'],
          localeHeader: request.headers()[SITE_LOCALE_HEADER],
        });
        if (posts.length === 1) return new Promise<void>(() => undefined);
        return route.fulfill({
          status: 200,
          contentType: 'text/plain; charset=utf-8',
          headers: { 'X-Request-Id': REQUEST_ID_B },
          body: ANSWER_B,
        });
      });
      try {
        await page.clock.install();
        await openShell(page, path);
        await ask(page, question);
        await expect.poll(() => posts.length).toBe(1);
        await page.clock.runFor(IDLE_MS);
        await expect(page.locator('[data-kind="error"]')).toContainText(
          fillShellState(states.timeoutBody, { seconds: String(IDLE_MS / MS_PER_SECOND) }),
        );
        await page.getByRole('button', { name: states.retryLabel }).click();
        await expect.poll(() => posts.length).toBe(2);

        const [first, second] = posts;
        for (const post of [first, second]) {
          expect(post?.body.question).toBe(question);
          expect(post?.body.locale).toBe(locale);
          expect(post?.localeHeader).toBe(locale);
          expect(post?.body.conversationId).toMatch(UUID_V4);
        }
        expect(second?.body.conversationId).toBe(first?.body.conversationId);
        await expect(page.locator(SHELL_OUTPUT).filter({ hasText: ANSWER_B })).toHaveCount(1);
        await expect(page.locator(SHELL_INPUT).first()).toBeEnabled();
        await ask(page, `${question} again`);
        await expect.poll(() => posts.length).toBe(3);
      } finally {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
      }
    });
  }
});
