import { fillShellState, shellStates } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';
import { MS_PER_SECOND } from '@/lib/time/time';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const SHELL_INPUT = '[data-testid="shell-form"] input';
const SHELL_FORM = '[data-testid="shell-form"]';
const IDLE_MS = 15_000;
const WAIT_SECONDS = '2280';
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
  test('a 429 with Retry-After becomes a visible countdown', async ({ page }) => {
    await page.route('**/api/ask', (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/json',
        headers: { 'Retry-After': WAIT_SECONDS, 'X-Request-Id': 'limited-e2e' },
        body: JSON.stringify({ error: 'rate limit exceeded' }),
      }),
    );
    await openShell(page);
    await ask(page, 'one question too many');
    const notice = page.locator('[data-kind="ratelimit"]');
    await expect(notice).toContainText('! slow down: 38 min until the next question');
    await expect(notice).toContainText('help, cat stack.md and whoami still work.');
    await expect(page.locator('[data-kind="error"]')).toHaveCount(0);
  });

  test('a 503 reads as shell stderr with a local fallback and the request id', async ({ page }) => {
    await page.route('**/api/ask', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        headers: { 'X-Request-Id': 'stderr-e2e' },
        body: JSON.stringify({ error: 'temporarily unavailable' }),
      }),
    );
    await openShell(page);
    await ask(page, 'are you there?');
    await expect(page.locator('[data-kind="error"] strong')).toHaveText('ask: 503');
    await expect(page.locator('[data-kind="hint"]')).toContainText('cat stack.md (works offline)');
    await expect(page.locator('[data-testid="shell-receipt"]')).toHaveCount(0);
  });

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
