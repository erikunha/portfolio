import { settleFrames, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { installChunkedAsk } from '@/tests/e2e/_helpers/mock-backend';
import { askShell, openShell, SHELL_SELECTOR } from '@/tests/e2e/_helpers/shell';
import { tabKey } from '@/tests/e2e/_helpers/tab-key';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const PHONE = { width: WIDTH.PHONE_COMPACT, height: 812 };
const QUESTION = 'what does Erik build?';
const OPENING = 'Erik builds agent platforms.';
const UNPUNCTUATED = OPENING.replace('.', '');
const ANSWER = `${OPENING} He writes eval harnesses and guardrails for production language model systems. Every prompt change runs an evaluation before it ships, and the results are kept with the change.`;
const HELD = '[role="log"] [data-held]';
const TYPED = `${SHELL_SELECTOR.output}[aria-hidden="true"]`;
const HISTORY_COMMANDS = 8;
const DRAG_HISTORY_COMMANDS = 2;
const TYPING_TIMEOUT_MS = 20_000;
const SUBPIXEL_PX = 1;
const DRAG_PX = 8;
const DRAGS = 3;
const FILLER_SENTENCES = 6;

async function answerBeingTyped(page: Page) {
  const chunked = await installChunkedAsk(page);
  await openShell(page);
  await askShell(page, QUESTION);
  await expect.poll(chunked.requests).toBe(1);
  await chunked.push(ANSWER);
  await chunked.end();
  await expect(page.locator(SHELL_SELECTOR.receipt)).toHaveCount(1);
  await expect(page.locator(SHELL_SELECTOR.caret)).toHaveCount(1);
}

function outsideFeed(page: Page, selector: string): Promise<number> {
  return page.evaluate(
    ([feed, target]) => {
      const view = document.querySelector(feed as string)?.getBoundingClientRect();
      const box = document.querySelector(target as string)?.getBoundingClientRect();
      if (!view || !box) return Number.POSITIVE_INFINITY;
      return Math.max(box.bottom - view.bottom, view.top - box.top);
    },
    [SHELL_SELECTOR.feed, selector] as const,
  );
}

async function pushAndAwaitTyped(
  page: Page,
  push: (text: string) => Promise<void>,
  marker: string,
) {
  await push(`${UNPUNCTUATED} ${marker} `);
  await expect(page.locator(TYPED)).toContainText(marker, { timeout: TYPING_TIMEOUT_MS });
  await settleFrames(page);
}

function feedPosition(page: Page): Promise<{ top: number; gap: number }> {
  return page.locator(SHELL_SELECTOR.feed).evaluate((feed) => ({
    top: feed.scrollTop,
    gap: feed.scrollHeight - feed.scrollTop - feed.clientHeight,
  }));
}

test('a slow drag up holds while the answer is typed, and the end is followed again', {
  tag: '@cross-browser',
}, async ({ page }) => {
  await page.setViewportSize(PHONE);
  const chunked = await installChunkedAsk(page);
  await openShell(page);
  for (let run = 0; run < DRAG_HISTORY_COMMANDS; run += 1) await askShell(page, 'help');
  await askShell(page, QUESTION);
  await expect.poll(chunked.requests).toBe(1);
  for (let sentence = 0; sentence < FILLER_SENTENCES; sentence += 1) {
    await pushAndAwaitTyped(page, chunked.push, `filler ${sentence}`);
  }
  const start = await feedPosition(page);
  expect(start.top).toBeGreaterThan(DRAGS * DRAG_PX);
  expect(start.gap).toBeLessThanOrEqual(SUBPIXEL_PX);

  for (let drag = 0; drag < DRAGS; drag += 1) {
    await page.locator(SHELL_SELECTOR.feed).evaluate((feed, px) => feed.scrollBy(0, -px), DRAG_PX);
    await settleFrames(page);
    await pushAndAwaitTyped(page, chunked.push, `dragged ${drag}`);
  }
  const held = await feedPosition(page);
  expect(Math.abs(start.top - DRAGS * DRAG_PX - held.top)).toBeLessThanOrEqual(SUBPIXEL_PX);

  await page.locator(SHELL_SELECTOR.feed).evaluate((feed) => feed.scrollTo(0, feed.scrollHeight));
  await settleFrames(page);
  await pushAndAwaitTyped(page, chunked.push, 'returned');
  const followed = await feedPosition(page);
  expect(followed.top).toBeGreaterThan(held.top);
  expect(followed.gap).toBeLessThanOrEqual(SUBPIXEL_PX);
  await chunked.end();
});

test.describe('a typed answer with a receipt on a 375 wide screen', {
  tag: '@cross-browser',
}, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(PHONE);
  });

  for (const reveal of ['typing ends by itself', 'Escape reveals it'] as const) {
    test(`keeps the receipt inside the visible feed when ${reveal}`, async ({ page }) => {
      await answerBeingTyped(page);
      if (reveal === 'Escape reveals it') await page.keyboard.press('Escape');
      await expect(page.locator(SHELL_SELECTOR.caret)).toHaveCount(0, {
        timeout: TYPING_TIMEOUT_MS,
      });
      await expect
        .poll(() => outsideFeed(page, SHELL_SELECTOR.receipt))
        .toBeLessThanOrEqual(SUBPIXEL_PX);
    });
  }

  test('select all copies the answer once while it is typed', async ({ page }) => {
    await answerBeingTyped(page);
    await expect(page.locator(TYPED)).toContainText(OPENING, { timeout: TYPING_TIMEOUT_MS });
    await page.locator(SHELL_SELECTOR.feed).focus();
    await page.keyboard.press('ControlOrMeta+a');
    const copied = await page.evaluate(() => window.getSelection()?.toString() ?? '');
    await expect(page.locator(HELD).first()).toBeAttached();
    expect(copied.split(OPENING)).toHaveLength(2);
  });

  test('Shift+Tab onto a held button shows it without moving the page', async ({
    page,
    browserName,
  }) => {
    const chunked = await installChunkedAsk(page);
    await openShell(page);
    for (let run = 0; run < HISTORY_COMMANDS; run += 1) await askShell(page, 'help');
    await askShell(page, QUESTION);
    await expect.poll(chunked.requests).toBe(1);
    await chunked.push(ANSWER);
    await chunked.end();
    await expect(page.locator(HELD).first()).toBeAttached();
    const before = await page.evaluate(() => window.scrollY);

    await page.keyboard.press(tabKey(browserName, 'backward'));

    const focused = `${SHELL_SELECTOR.receipt} button:focus`;
    await expect(page.locator(focused)).toHaveCount(1);
    await expect(page.locator(HELD)).toHaveCount(0);
    await expect.poll(() => outsideFeed(page, focused)).toBeLessThanOrEqual(SUBPIXEL_PX);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
});
