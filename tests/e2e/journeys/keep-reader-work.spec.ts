import type { Page } from '@playwright/test';
import { contactCopy } from '@/content/contact-copy';
import { errorsClientContent, reloadLossNotice } from '@/content/errors-client';
import { SHELL_LIMITS, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { CHUNK_RECOVERY_STORAGE_KEY } from '@/lib/errors/chunk-load-recovery.client';
import { fillVisitorMessage, scrollToClockPanel } from '@/tests/e2e/_helpers/contact-journey';
import { horizontalOverflow, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, test } from '@/tests/e2e/_helpers/test';

const CHUNK_GLOB = '**/_next/static/chunks/**/*.js';
const ASK_GLOB = '**/api/ask';
const FORM_CHUNK_MARKER = 'contact-send';
const CLOCK_CHUNK_MARKER = 'ctz-announce';
const HEAD_METHOD = 'HEAD';
const NOT_FOUND_STATUS = 404;
const ISLAND_TIMEOUT_MS = 20_000;
const DESKTOP_WIDTH = 1280;
const VIEWPORT_HEIGHT = 800;
const CONTACT_SECTION = '#sec-contact';
const CLOCK_PANEL = '.contact-timezone';
const CONTACT_FORM = '[data-testid="contact-form"]';
const ANSWER = 'He builds web products.';
const QUESTION = 'what does he build';
const DRAFT = 'a second thought';
const LOCALE = SITE_LOCALE.en;
const LOCALE_PATHS = [
  { path: '/', locale: SITE_LOCALE.en },
  { path: '/pt', locale: SITE_LOCALE.pt },
] as const;

async function loseChunk(page: Page, marker: string, when: Promise<unknown>) {
  let lost: string | undefined;
  await page.route(CHUNK_GLOB, async (route) => {
    const sent = route.request();
    if (sent.method() === HEAD_METHOD) {
      return sent.url() === lost ? route.fulfill({ status: NOT_FOUND_STATUS }) : route.continue();
    }
    const response = await route.fetch();
    const body = await response.text();
    if (!body.includes(marker)) return route.fulfill({ response, body });
    lost = sent.url();
    await when;
    return route.fulfill({ status: NOT_FOUND_STATUS });
  });
}

function documentsAsked(page: Page): string[] {
  const documents: string[] = [];
  page.on('request', (sent) => {
    if (sent.isNavigationRequest() && sent.frame() === page.mainFrame()) documents.push(sent.url());
  });
  return documents;
}

const probeAnswered = (page: Page) =>
  page.waitForResponse((response) => response.request().method() === HEAD_METHOD, {
    timeout: ISLAND_TIMEOUT_MS,
  });

const recoveryStamp = (page: Page) =>
  page.evaluate((key) => sessionStorage.getItem(key), CHUNK_RECOVERY_STORAGE_KEY);

const field = (page: Page) => page.getByRole('textbox', { name: shellUi[LOCALE].inputLabel });
const transcript = (page: Page) => page.getByRole('log');
const toolbarHelp = (page: Page) => page.getByRole('button', { name: 'help', exact: true });
const ran = (command: string) => `${shellUi[LOCALE].prompt} ${command}`;

async function openShell(page: Page) {
  await page.goto('/');
  await scrollToCenter(field(page));
  await waitForHydration(page, `[aria-label="${shellUi[LOCALE].inputLabel}"]`);
}

async function ask(page: Page) {
  await field(page).fill(QUESTION);
  await field(page).press('Enter');
  await expect(transcript(page)).toContainText(ran(QUESTION));
}

test.describe('a lost script leaves what the reader asked and sent', {
  tag: '@cross-browser',
}, () => {
  for (const moment of ['while the answer is pending', 'after the answer'] as const) {
    test(`keeps the transcript when a script is lost ${moment}`, async ({ page }) => {
      const answer = Promise.withResolvers<void>();
      const loss = Promise.withResolvers<void>();
      await page.route(ASK_GLOB, async (route) => {
        await answer.promise;
        await route.fulfill({ status: 200, contentType: 'text/plain', body: ANSWER });
      });
      await loseChunk(page, FORM_CHUNK_MARKER, loss.promise);
      const documents = documentsAsked(page);
      await openShell(page);
      await ask(page);
      if (moment === 'after the answer') {
        answer.resolve();
        await expect(transcript(page)).toContainText(ANSWER);
      }

      const probe = probeAnswered(page);
      loss.resolve();
      await scrollToCenter(page.locator(CONTACT_SECTION));
      expect((await probe).status()).toBe(NOT_FOUND_STATUS);
      await expect(
        page
          .locator(CONTACT_SECTION)
          .getByRole('button', { name: errorsClientContent[LOCALE].retryLabel }),
      ).toBeVisible({ timeout: ISLAND_TIMEOUT_MS });
      answer.resolve();

      await expect(transcript(page)).toContainText(ran(QUESTION));
      await expect(transcript(page)).toContainText(ANSWER);
      expect(await recoveryStamp(page)).toBeNull();
      expect(documents).toHaveLength(1);
      await drainRoutes(page);
    });
  }

  test('keeps a sent message on screen when a script is lost', async ({ page }) => {
    const loss = Promise.withResolvers<void>();
    await installMockBackend(page, { contact: 'happy', log: 'accept' });
    await loseChunk(page, CLOCK_CHUNK_MARKER, loss.promise);
    const documents = documentsAsked(page);
    await page.goto('/');
    await scrollToCenter(page.locator(CONTACT_SECTION));
    await waitForHydration(page, CONTACT_FORM);
    const form = page.locator(CONTACT_FORM);
    await fillVisitorMessage(form);
    await form.getByRole('button', { name: contactCopy[LOCALE].form.submit, exact: true }).click();
    await expect(page.getByTestId('contact-success')).toBeVisible();

    const probe = probeAnswered(page);
    loss.resolve();
    await scrollToClockPanel(page);
    expect((await probe).status()).toBe(NOT_FOUND_STATUS);
    await expect(
      page.locator(CLOCK_PANEL).getByRole('button', { name: contactCopy[LOCALE].timezone.reload }),
    ).toBeVisible({ timeout: ISLAND_TIMEOUT_MS });

    await expect(page.getByTestId('contact-success')).toBeVisible();
    expect(await recoveryStamp(page)).toBeNull();
    expect(documents).toHaveLength(1);
    await drainRoutes(page);
  });

  test('keeps a picked time zone when a script is lost', async ({ page }) => {
    const loss = Promise.withResolvers<void>();
    await loseChunk(page, FORM_CHUNK_MARKER, loss.promise);
    const documents = documentsAsked(page);
    await page.goto('/');
    const panel = page.locator(CLOCK_PANEL);
    await scrollToClockPanel(page);
    const combobox = panel.getByRole('combobox');
    await expect(combobox).toBeVisible({ timeout: ISLAND_TIMEOUT_MS });
    await combobox.click();
    await combobox.pressSequentially('tokyo');
    await panel.getByRole('option', { name: /Tokyo/ }).click();
    await expect(page.getByTestId('contact-timezone')).toHaveAttribute('data-picked', 'true');

    const probe = probeAnswered(page);
    loss.resolve();
    await scrollToCenter(page.locator(CONTACT_SECTION));
    expect((await probe).status()).toBe(NOT_FOUND_STATUS);
    await expect(
      page
        .locator(CONTACT_SECTION)
        .getByRole('button', { name: errorsClientContent[LOCALE].retryLabel }),
    ).toBeVisible({ timeout: ISLAND_TIMEOUT_MS });

    await expect(page.getByTestId('contact-timezone')).toHaveAttribute('data-picked', 'true');
    expect(await recoveryStamp(page)).toBeNull();
    expect(documents).toHaveLength(1);
    await drainRoutes(page);
  });
});

test.describe('a toolbar or retry button leaves the draft', { tag: '@cross-browser' }, () => {
  test('keeps the draft when the retry of a timed out question runs', async ({ page }) => {
    await page.clock.install();
    const posts: string[] = [];
    page.on('request', (sent) => {
      if (sent.method() === 'POST' && sent.url().endsWith('/api/ask')) posts.push(sent.url());
    });
    await page.route(ASK_GLOB, () => new Promise<void>(() => undefined));
    await openShell(page);
    await ask(page);
    await expect.poll(() => posts.length).toBe(1);
    await page.clock.fastForward(SHELL_LIMITS.requestTimeoutMs);
    const retry = page.getByRole('button', { name: shellStates[LOCALE].retryLabel });
    await expect(retry).toBeVisible();
    await field(page).fill(DRAFT);

    await retry.click();

    await expect.poll(() => posts.length).toBe(2);
    await expect(field(page)).toHaveValue(DRAFT);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('runs help and keeps the draft', async ({ page }) => {
    await openShell(page);
    await field(page).fill(DRAFT);

    await toolbarHelp(page).click();

    await expect(transcript(page)).toContainText(ran('help'));
    await expect(field(page)).toHaveValue(DRAFT);
  });

  test('gives the draft back with Down after Up and a toolbar button', async ({ page }) => {
    await openShell(page);
    await field(page).fill('whoami');
    await field(page).press('Enter');
    await expect(transcript(page)).toContainText(ran('whoami'));
    await field(page).fill(DRAFT);
    await field(page).press('ArrowUp');
    await expect(field(page)).toHaveValue('whoami');

    await toolbarHelp(page).click();
    await expect(transcript(page)).toContainText(ran('help'));
    await field(page).press('ArrowDown');

    await expect(field(page)).toHaveValue(DRAFT);
  });
});

test.describe('the warning about what a reload loses fits the screen', {
  tag: '@cross-browser',
}, () => {
  for (const { path, locale } of LOCALE_PATHS) {
    for (const [place, marker, home] of [
      ['a broken section', FORM_CHUNK_MARKER, CONTACT_SECTION],
      ['the stale clock panel', CLOCK_CHUNK_MARKER, CLOCK_PANEL],
    ] as const) {
      test(`in ${place} on ${path}`, async ({ page }) => {
        await page.setViewportSize({ width: WIDTH.PHONE_NARROW, height: VIEWPORT_HEIGHT });
        await loseChunk(page, marker, Promise.resolve());
        await page.addInitScript(
          (key) => sessionStorage.setItem(key, String(Date.now())),
          CHUNK_RECOVERY_STORAGE_KEY,
        );
        await page.goto(path);
        const region = page.locator(home);
        const notice = region.getByText(reloadLossNotice[locale]);
        if (home === CONTACT_SECTION) {
          await scrollToCenter(region);
          await region
            .getByRole('button', { name: errorsClientContent[locale].retryLabel })
            .click({ timeout: ISLAND_TIMEOUT_MS });
        }

        for (const width of [WIDTH.PHONE_NARROW, WIDTH.PHONE_COMPACT, DESKTOP_WIDTH]) {
          await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
          if (home === CLOCK_PANEL) await scrollToClockPanel(page);
          else await scrollToCenter(region);
          await expect(notice).toBeVisible({ timeout: ISLAND_TIMEOUT_MS });

          const overflow = await notice.evaluate((node) => {
            const box = node.getBoundingClientRect();
            return {
              clipped: node.scrollWidth > node.clientWidth,
              outside: box.left < 0 || box.right > document.documentElement.clientWidth,
            };
          });
          expect(overflow, `the warning at ${width}px`).toEqual({ clipped: false, outside: false });
          expect(await horizontalOverflow(page), `the page at ${width}px`).toEqual([]);
        }
        await drainRoutes(page);
      });
    }
  }
});
