import type { ElementHandle, Locator, Page, Request } from '@playwright/test';
import { errorsClientContent } from '@/content/errors-client';
import { localizedSectionLabel, SECTION_ID } from '@/content/section-registry';
import { ShellCommand, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { isExpectedConsoleError } from '@/tests/e2e/_helpers/console-errors';
import { expectStableFor, settleFrames, VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import {
  MOTION_TOPBAR_TOGGLE,
  openSectionMenu,
  waitForHydration,
} from '@/tests/e2e/_helpers/hydration';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { trackPendingRequests } from '@/tests/e2e/_helpers/pending-requests';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { tabKey } from '@/tests/e2e/_helpers/tab-key';
import { expect, test } from '@/tests/e2e/_helpers/test';

const SHELL = {
  name: 'the terminal',
  section: `#${SECTION_ID.shell}`,
  menuLabel: localizedSectionLabel(SITE_LOCALE.en, SECTION_ID.shell),
  server: '[data-testid="shell-form"]',
  marker: 'shell-stop-pill',
} as const;
const FORM = {
  name: 'the contact form',
  section: `#${SECTION_ID.contact}`,
  menuLabel: localizedSectionLabel(SITE_LOCALE.en, SECTION_ID.contact),
  server: '[data-testid="contact-form"]',
  marker: 'contact-honeypot',
} as const;
type Island = typeof SHELL | typeof FORM;
const ISLANDS = [SHELL, FORM] as const;

const SHELL_INPUT = `[aria-label="${shellUi[SITE_LOCALE.en].inputLabel}"]`;
const NAME_FIELD = '[data-testid="contact-form"] [name="name"]';
const EMAIL_FIELD = '[data-testid="contact-form"] [name="email"]';
const MESSAGE_FIELD = '[data-testid="contact-form"] [name="message"]';
const SEND = '[data-testid="contact-form"] button[type="submit"]';
const COUNTER = '.contact-count';
const PROMPT_LINE = '.shell-line-prompt';
const PLACEHOLDER = '.shell-placeholder-text';
const SHELL_CURSOR = '.shell-input-wrap .shell-cursor';
const SECTION_NAV = '#section-nav';
const OTHER_PAGE = '/privacy';

const VISITOR = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  message: 'I have a role that fits what you wrote about performance work.',
} as const;
const COMMAND = 'whoami';
const DRAFT = 'keep this draft';
const CARET = 3;
const SUBPIXEL_PX = 1;
const NEAR_PX = 24;
const PROMPT = {
  above: '[data-testid="shell-form"]',
  below: '.shell-ai-notice',
  start: '.shell-prompt',
  end: '.shell-input',
} as const;
const SUBMIT_ROW = {
  above: '.contact-submit-row',
  below: '.contact-privacy',
  start: '.contact-submit-row',
  end: '.contact-submit-row',
} as const;
const LONG_COMMAND = 'the quick brown fox jumps over the lazy dog 0123456789';
const KEY_DELAY_MS = 20;
const KEYS_BEFORE_ARRIVAL = 8;
const TAB_LIMIT = 250;
const ERRORS = errorsClientContent[SITE_LOCALE.en];
const ATTEMPTS_PER_LOAD = 2;

function commandButton(command: string): string {
  return `[data-testid="shell-commands"] [data-cmd="${command}"]`;
}

async function routeIslands(page: Page) {
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const asked = new Map<string, number>();
  const held = new Set<string>();
  const failing = new Map<string, number>();
  await page.route('**/_next/static/**/*.js', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    for (const { marker } of ISLANDS) {
      if (!body.includes(marker)) continue;
      asked.set(marker, (asked.get(marker) ?? 0) + 1);
      if (held.has(marker)) await released;
      const left = failing.get(marker) ?? 0;
      if (left > 0) {
        failing.set(marker, left - 1);
        await route.abort();
        return;
      }
    }
    await route.fulfill({ response, body });
  });
  return {
    hold: (...islands: Island[]) => {
      for (const { marker } of islands) held.add(marker);
    },
    release: () => release(),
    fail: ({ marker }: Island, times: number) => {
      failing.set(marker, times);
    },
    asked: ({ marker }: Island) => asked.get(marker) ?? 0,
    counts: () => ISLANDS.map(({ marker }) => asked.get(marker) ?? 0),
  };
}

const releaseHeldChunks = new WeakMap<Page, () => void>();

async function holdIsland(page: Page, ...islands: Island[]) {
  const route = await routeIslands(page);
  route.hold(...islands);
  releaseHeldChunks.set(page, route.release);
  return route;
}

async function coveredBy(page: Page, island: Island, line: Locator): Promise<string[]> {
  const over = (await line.boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  return page.locator(island.server).evaluate(
    (server, { box, slack }) => {
      const root = server.closest('.lazy-island') as Element;
      return Array.from(root.querySelectorAll('input, textarea, button, a, p'))
        .filter((element) => !element.closest('.island-line, .eb-fallback'))
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          return (
            rect.height > 0 && rect.bottom > box.y + slack && rect.top < box.y + box.height - slack
          );
        })
        .map((element) => element.outerHTML.slice(0, 60));
    },
    { box: over, slack: SUBPIXEL_PX },
  );
}

async function expectBetween(
  page: Page,
  notice: Locator,
  { above, below, start, end }: typeof PROMPT | typeof SUBMIT_ROW,
): Promise<void> {
  const parts = [page.locator(above), notice, page.locator(below)];
  const edges = [page.locator(start), page.locator(end)];
  const elements = await Promise.all([...parts, ...edges].map((part) => part.elementHandle()));
  const [upper, middle, lower, first, last] = await page.evaluate(
    (nodes) =>
      nodes.map((node) => {
        if (!node?.isConnected || !node.getClientRects().length) return null;
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      }),
    elements,
  );
  if (!upper || !middle || !lower || !first || !last) {
    throw new Error('a part around the notice is not on screen');
  }
  expect(Math.abs(middle.x - first.x)).toBeLessThanOrEqual(SUBPIXEL_PX);
  expect(Math.abs(middle.x + middle.width - (last.x + last.width))).toBeLessThanOrEqual(
    SUBPIXEL_PX,
  );
  const gap = middle.y - (upper.y + upper.height);
  expect(gap).toBeGreaterThanOrEqual(-SUBPIXEL_PX);
  expect(gap).toBeLessThanOrEqual(NEAR_PX);
  expect(lower.y - (middle.y + middle.height)).toBeGreaterThanOrEqual(-SUBPIXEL_PX);
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (entry) => {
    if (entry.type() === 'error' && !isExpectedConsoleError(entry.text(), page.url())) {
      errors.push(entry.text());
    }
  });
  return errors;
}

async function openUnscrolled(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await waitForHydration(page, '.skip-to-content');
}

async function openSettled(page: Page, path = '/'): Promise<void> {
  const requests = trackPendingRequests(page);
  await openUnscrolled(page, path);
  await requests.answered();
}

async function bringNear(page: Page, island: Island): Promise<void> {
  await page.locator(island.section).evaluate((section) => section.scrollIntoView());
  await expect(page.locator(island.server)).toBeVisible();
}

async function serverNode(page: Page, island: Island): Promise<ElementHandle> {
  return (await page.locator(island.server).elementHandle()) as ElementHandle;
}

async function isSameNode(page: Page, island: Island, node: ElementHandle): Promise<boolean> {
  return page.evaluate(([element, selector]) => element === document.querySelector(selector), [
    node,
    island.server,
  ] as const);
}

async function tabTo(page: Page, browserName: string, target: Locator): Promise<void> {
  const key = tabKey(browserName);
  for (let presses = 0; presses < TAB_LIMIT; presses += 1) {
    await page.keyboard.press(key);
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error(`${TAB_LIMIT} Tab presses never reached the target`);
}

async function typeAcrossArrival(field: Locator, text: string, release: () => void): Promise<void> {
  const typing = field.pressSequentially(text, { delay: KEY_DELAY_MS });
  await expect
    .poll(async () => (await field.inputValue()).length)
    .toBeGreaterThanOrEqual(KEYS_BEFORE_ARRIVAL);
  release();
  await typing;
}

async function fillByKeyboard(page: Page, browserName: string): Promise<void> {
  await page.keyboard.type(VISITOR.name);
  await page.keyboard.press(tabKey(browserName));
  await page.keyboard.type(VISITOR.email);
  await tabTo(page, browserName, page.locator(MESSAGE_FIELD));
  await page.keyboard.type(VISITOR.message);
}

test.describe('the terminal and the contact form load on demand', { tag: '@cross-browser' }, () => {
  test.beforeEach(async ({ page }) => {
    await installMockBackend(page, { ask: 'happy', log: 'accept', contact: 'happy' });
  });

  test.afterEach(({ page }) => {
    releaseHeldChunks.get(page)?.();
    return drainRoutes(page);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: VIEWPORTS.PHONE });

    for (const path of ['/', '/pt'] as const) {
      test(`${path} asks for neither chunk until the visitor goes to it`, async ({ page }) => {
        const chunks = await routeIslands(page);
        await openSettled(page, path);
        expect(chunks.counts()).toEqual([0, 0]);

        await bringNear(page, SHELL);
        await waitForHydration(page, SHELL.server);
        expect(chunks.counts()).toEqual([1, 0]);

        await bringNear(page, FORM);
        await waitForHydration(page, FORM.server);
        expect(chunks.counts()).toEqual([1, 1]);
      });
    }
  });

  test.describe('on a phone, once the visitor moves', () => {
    test.use({ viewport: VIEWPORTS.PHONE });

    test('the first scroll loads the section just below the screen, and no other', async ({
      page,
    }) => {
      const chunks = await routeIslands(page);
      await openSettled(page);
      expect(chunks.counts()).toEqual([0, 0]);

      await page.evaluate(() => window.scrollBy(0, 1));

      await waitForHydration(page, SHELL.server);
      expect(chunks.counts()).toEqual([1, 0]);
    });
  });

  test.describe('on a wide screen', () => {
    test.use({ viewport: VIEWPORTS.DESKTOP });

    test('the terminal that is on screen loads, and the form below waits', async ({ page }) => {
      const chunks = await routeIslands(page);
      await openSettled(page);

      await waitForHydration(page, SHELL.server);
      expect(chunks.counts()).toEqual([1, 0]);
    });

    test('turning motion off while the code is on its way keeps the server markup', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      const chunks = await holdIsland(page, SHELL, FORM);
      await openUnscrolled(page);
      const nodes = [await serverNode(page, SHELL), await serverNode(page, FORM)];

      await page.locator(MOTION_TOPBAR_TOGGLE).click();
      await expect.poll(chunks.counts).toEqual([1, 1]);
      await expectStableFor(async () => errors.length);
      for (const [index, island] of ISLANDS.entries()) {
        expect(await isSameNode(page, island, nodes[index] as ElementHandle)).toBe(true);
      }

      chunks.release();
      for (const island of ISLANDS) await waitForHydration(page, island.server);
      expect(errors).toEqual([]);
    });
  });

  test('a command typed before the code arrives is kept, with its caret, and runs once', async ({
    page,
  }) => {
    const shell = await holdIsland(page, SHELL);
    await openUnscrolled(page);
    await bringNear(page, SHELL);
    const node = await serverNode(page, SHELL);
    const input = page.locator(SHELL_INPUT);
    await input.pressSequentially(COMMAND);
    await input.evaluate((field: HTMLInputElement, at) => field.setSelectionRange(at, at), CARET);
    await expect.poll(() => shell.asked(SHELL)).toBe(1);

    shell.release();
    await waitForHydration(page, SHELL.server);

    expect(await isSameNode(page, SHELL, node)).toBe(true);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(COMMAND);
    expect(await input.evaluate((field: HTMLInputElement) => field.selectionStart)).toBe(CARET);
    await input.press('Enter');
    await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
  });

  test('Enter pressed before the code arrives runs the command once when it lands', async ({
    page,
  }) => {
    const shell = await holdIsland(page, SHELL);
    await openUnscrolled(page);
    await bringNear(page, SHELL);
    const address = page.url();
    const input = page.locator(SHELL_INPUT);
    await input.pressSequentially(COMMAND);
    await expect(input).toHaveValue(COMMAND);
    await input.press('Enter');
    await expectStableFor(async () => page.url());

    shell.release();
    await waitForHydration(page, SHELL.server);

    await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
    await expect(page.locator(PROMPT_LINE)).toContainText(COMMAND);
    await expect(input).toHaveValue('');
    expect(page.url()).toBe(address);
  });

  test('Enter that waits says the code is still loading under the prompt, and runs once', async ({
    page,
  }) => {
    await page.setViewportSize(VIEWPORTS.PHONE);
    const shell = await holdIsland(page, SHELL);
    await openUnscrolled(page);
    await bringNear(page, SHELL);
    const input = page.locator(SHELL_INPUT);
    const line = page.getByText(ERRORS.stillLoading.terminal);
    await expect(page.locator(SHELL_CURSOR)).toBeVisible();
    await input.fill(COMMAND);
    await expect(page.locator(SHELL_CURSOR)).toBeHidden();
    await expect(line).toHaveCount(0);

    await input.press('Enter');

    await expect(line).toBeVisible();
    await expect(line).toHaveAttribute('aria-live', 'polite');
    await expectBetween(page, line, PROMPT);
    await expect(input).toHaveValue(COMMAND);

    shell.release();
    await waitForHydration(page, SHELL.server);
    await expect(line).toHaveCount(0);
    await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
    await expect(input).toBeFocused();
  });

  test('Send that waits says the code is still loading under the button', async ({ page }) => {
    const form = await holdIsland(page, FORM);
    await openUnscrolled(page);
    await bringNear(page, FORM);
    const line = page.getByText(ERRORS.stillLoading.form);
    await page.locator(NAME_FIELD).fill(VISITOR.name);
    await page.locator(EMAIL_FIELD).fill(VISITOR.email);
    await page.locator(MESSAGE_FIELD).fill(VISITOR.message);

    await page.locator(SEND).click();

    await expect(line).toBeVisible();
    await expectBetween(page, line, SUBMIT_ROW);
    const posted = page.waitForRequest('**/api/contact');
    form.release();
    expect((await posted).postDataJSON()).toMatchObject(VISITOR);
    await expect(line).toHaveCount(0);
  });

  for (const { viewport, room } of [
    { viewport: VIEWPORTS.PHONE_NARROW, room: 66 },
    { viewport: { width: VIEWPORTS.TABLET.width, height: 800 }, room: 38 },
  ]) {
    test(`the pending send notice uses the idle line space above the dock at ${viewport.width}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const form = await holdIsland(page, FORM);
      await openUnscrolled(page, '/pt');
      await bringNear(page, FORM);
      await page.locator(NAME_FIELD).fill(VISITOR.name);
      await page.locator(EMAIL_FIELD).fill(VISITOR.email);
      await page.locator(MESSAGE_FIELD).fill(VISITOR.message);
      const send = page.locator(SEND);
      const idle = page.getByTestId('contact-status');
      await expect(idle).toBeVisible();
      const dock = page.locator('.dock');
      const top = await dock.evaluate((bar) => bar.getBoundingClientRect().top);
      await send.evaluate((button, bottom) => {
        window.scrollBy({
          top: button.getBoundingClientRect().bottom - bottom,
          behavior: 'instant',
        });
      }, top - room);
      await settleFrames(page);
      await send.click();

      const notice = page.getByText(errorsClientContent[SITE_LOCALE.pt].stillLoading.form);
      await expect(notice).toBeVisible();
      await expectBetween(page, notice, SUBMIT_ROW);
      const bottom = await notice.evaluate((line) => line.getBoundingClientRect().bottom);
      expect(bottom).toBeLessThanOrEqual(
        await dock.evaluate((bar) => bar.getBoundingClientRect().top),
      );
      await expect(idle).toBeHidden();
      const posted = page.waitForRequest('**/api/contact');
      form.release();
      expect((await posted).postDataJSON()).toMatchObject(VISITOR);
      await expect(notice).toHaveCount(0);
    });
  }

  test('the Portuguese send notice fits in two lines on a narrow phone', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    const form = await holdIsland(page, FORM);
    await openUnscrolled(page, '/pt');
    await bringNear(page, FORM);
    await page.locator(NAME_FIELD).fill(VISITOR.name);
    await page.locator(EMAIL_FIELD).fill(VISITOR.email);
    await page.locator(MESSAGE_FIELD).fill(VISITOR.message);
    await page.locator(SEND).click();

    const notice = page.getByText(errorsClientContent[SITE_LOCALE.pt].stillLoading.form);
    await expect(notice).toBeVisible();
    await expectBetween(page, notice, SUBMIT_ROW);
    const lines = await notice.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    });
    expect(lines).toBeGreaterThan(0);
    expect(lines).toBeLessThanOrEqual(2);
    const posted = page.waitForRequest('**/api/contact');
    form.release();
    expect((await posted).postDataJSON()).toMatchObject(VISITOR);
  });

  test('a command button clicked before the code arrives acts when it lands', async ({ page }) => {
    const shell = await holdIsland(page, SHELL);
    await openUnscrolled(page);
    await bringNear(page, SHELL);
    await page.locator(commandButton(ShellCommand.Help)).click();
    await expect.poll(() => shell.asked(SHELL)).toBe(1);

    shell.release();
    await waitForHydration(page, SHELL.server);

    await expect(page.locator(SHELL_INPUT)).toHaveValue(ShellCommand.Help);
    await expect(page.locator(SHELL_INPUT)).toBeFocused();
    await expect(page.locator(PROMPT_LINE)).toHaveCount(0);
  });

  test('a button clicked over a typed draft runs its command and keeps the draft', async ({
    page,
  }) => {
    const shell = await holdIsland(page, SHELL);
    await openUnscrolled(page);
    await bringNear(page, SHELL);
    await page.locator(SHELL_INPUT).pressSequentially(DRAFT);
    await page.locator(commandButton(ShellCommand.WhoIs)).click();

    shell.release();
    await waitForHydration(page, SHELL.server);

    await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
    await expect(page.locator(PROMPT_LINE)).toContainText(ShellCommand.WhoIs);
    await expect(page.locator(SHELL_INPUT)).toHaveValue(DRAFT);
  });

  test('a message typed before the code arrives is kept, with focus and caret, and is sent', async ({
    page,
  }) => {
    const form = await holdIsland(page, FORM);
    await openUnscrolled(page);
    await bringNear(page, FORM);
    const node = await serverNode(page, FORM);
    await page.locator(NAME_FIELD).pressSequentially(VISITOR.name);
    await page.locator(EMAIL_FIELD).pressSequentially(VISITOR.email);
    const message = page.locator(MESSAGE_FIELD);
    await message.pressSequentially(VISITOR.message);
    await message.evaluate(
      (field: HTMLTextAreaElement, at) => field.setSelectionRange(at, at),
      CARET,
    );
    await expect.poll(() => form.asked(FORM)).toBe(1);

    form.release();
    await waitForHydration(page, FORM.server);

    expect(await isSameNode(page, FORM, node)).toBe(true);
    await expect(message).toBeFocused();
    await expect(page.locator(NAME_FIELD)).toHaveValue(VISITOR.name);
    await expect(page.locator(EMAIL_FIELD)).toHaveValue(VISITOR.email);
    await expect(message).toHaveValue(VISITOR.message);
    expect(await message.evaluate((field: HTMLTextAreaElement) => field.selectionStart)).toBe(
      CARET,
    );
    await expect(page.locator(COUNTER)).toContainText(String(VISITOR.message.length));
    const posted = page.waitForRequest('**/api/contact');
    await page.locator(SEND).click();
    expect((await posted).postDataJSON()).toMatchObject(VISITOR);
  });

  test('Send clicked before the code arrives sends once when it lands', async ({ page }) => {
    const form = await holdIsland(page, FORM);
    const posts: Request[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/contact')) posts.push(request);
    });
    await openUnscrolled(page);
    await bringNear(page, FORM);
    const address = page.url();
    await page.locator(NAME_FIELD).fill(VISITOR.name);
    await page.locator(EMAIL_FIELD).fill(VISITOR.email);
    await page.locator(MESSAGE_FIELD).fill(VISITOR.message);
    await page.locator(SEND).click();
    await expectStableFor(async () => posts.length);
    expect(posts).toHaveLength(0);

    form.release();

    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]?.postDataJSON()).toMatchObject(VISITOR);
    expect(page.url()).toBe(address);
  });

  test('values the browser filled in before the code arrived are kept and sent', async ({
    page,
  }) => {
    const form = await holdIsland(page, FORM);
    await openUnscrolled(page);
    await bringNear(page, FORM);
    await expect.poll(() => form.asked(FORM)).toBe(1);
    await page.evaluate(
      (fields) => {
        for (const [selector, value] of fields) {
          (document.querySelector(selector) as HTMLInputElement).value = value;
        }
      },
      [
        [NAME_FIELD, VISITOR.name],
        [EMAIL_FIELD, VISITOR.email],
        [MESSAGE_FIELD, VISITOR.message],
      ] as const,
    );

    form.release();
    await waitForHydration(page, FORM.server);

    await expect(page.locator(NAME_FIELD)).toHaveValue(VISITOR.name);
    await expect(page.locator(EMAIL_FIELD)).toHaveValue(VISITOR.email);
    await expect(page.locator(MESSAGE_FIELD)).toHaveValue(VISITOR.message);
    const posted = page.waitForRequest('**/api/contact');
    await page.locator(SEND).click();
    expect((await posted).postDataJSON()).toMatchObject(VISITOR);
  });

  for (const island of ISLANDS) {
    test(`the code of ${island.name} landing moves nothing on the page`, async ({ page }) => {
      const held = await holdIsland(page, island);
      await openUnscrolled(page);
      await page.locator(island.section).evaluate((section) => section.scrollIntoView());
      await expect.poll(() => held.asked(island)).toBe(1);
      const measure = () =>
        page.evaluate((selector) => {
          const { top, height } = (
            document.querySelector(selector) as Element
          ).getBoundingClientRect();
          return { top, height, page: document.documentElement.scrollHeight, y: window.scrollY };
        }, island.section);
      await expectStableFor(async () => (await measure()).page);
      const before = await measure();

      held.release();
      await waitForHydration(page, island.server);
      await settleFrames(page, 2, 'the frames after the island committed');

      const after = await measure();
      for (const key of ['top', 'height', 'page', 'y'] as const) {
        expect(Math.abs(after[key] - before[key]), key).toBeLessThanOrEqual(SUBPIXEL_PX);
      }
    });

    test(`a direct link to ${island.section} loads ${island.name} with no input`, async ({
      page,
    }) => {
      await page.setViewportSize(VIEWPORTS.PHONE);
      const chunks = await routeIslands(page);
      await page.goto(`/${island.section}`);
      await waitForHydration(page, island.server);
      await expect(page).toHaveURL(`/${island.section}`);
      await expect(page.locator(island.section)).toBeInViewport();
      expect(chunks.asked(island)).toBe(1);
    });

    test(`an in-page anchor to ${island.section} loads ${island.name}`, async ({ page }) => {
      await page.setViewportSize(VIEWPORTS.PHONE);
      const chunks = await routeIslands(page);
      await openSettled(page);
      expect(chunks.counts()).toEqual([0, 0]);

      await page.evaluate((hash) => {
        window.location.hash = hash;
      }, island.section);

      await waitForHydration(page, island.server);
      await expect(page).toHaveURL(`/${island.section}`);
      await expect(page.locator(island.section)).toBeInViewport();
      expect(chunks.asked(island)).toBe(1);
    });

    test(`the section menu takes focus to ${island.section} and loads ${island.name}`, async ({
      page,
    }) => {
      await openUnscrolled(page);
      await jumpFromMenu(page, island);
    });
  }

  test('a visitor tabbing into the terminal loads it and keeps focus and text', async ({
    page,
  }) => {
    const shell = await holdIsland(page, SHELL);
    await openUnscrolled(page);
    const input = page.locator(SHELL_INPUT);
    await expect(input).toBeVisible();
    await input.focus();
    await input.pressSequentially(COMMAND);
    await expect.poll(() => shell.asked(SHELL)).toBe(1);

    shell.release();
    await waitForHydration(page, SHELL.server);

    await expect(input).toBeFocused();
    await expect(input).toHaveValue(COMMAND);
  });

  test.describe('the reader who is quicker than the code', () => {
    test.use({ viewport: VIEWPORTS.PHONE });

    test('a link to the terminal from another page takes a command typed at once', async ({
      page,
    }) => {
      const errors = collectErrors(page);
      const shell = await holdIsland(page, SHELL);
      await openUnscrolled(page, OTHER_PAGE);
      await page.locator(`a[href="/${SHELL.section}"]`).filter({ visible: true }).first().click();
      await page.waitForURL(`**/${SHELL.section}`);
      await waitForHydration(page, '.skip-to-content');
      const input = page.locator(SHELL_INPUT);
      await expect(input).toBeInViewport();
      await input.click();
      await input.pressSequentially(COMMAND);
      await input.press('Enter');
      await expect.poll(() => shell.asked(SHELL)).toBe(1);

      shell.release();
      await waitForHydration(page, SHELL.server);

      await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
      await expect(page.locator(PROMPT_LINE)).toContainText(COMMAND);
      expect(errors).toEqual([]);
    });

    test('a link to the contact form from another page takes a message sent at once', async ({
      page,
      browserName,
    }) => {
      const errors = collectErrors(page);
      const form = await holdIsland(page, FORM);
      await openUnscrolled(page, OTHER_PAGE);
      await openSectionMenu(page);
      await page.locator(`${SECTION_NAV} a[href="/${FORM.section}"]`).click();
      await page.waitForURL(`**/${FORM.section}`);
      await waitForHydration(page, '.skip-to-content');
      await page.locator(NAME_FIELD).click();
      await fillByKeyboard(page, browserName);
      await page.locator(SEND).click();
      await expect.poll(() => form.asked(FORM)).toBe(1);
      const posted = page.waitForRequest('**/api/contact');

      form.release();

      expect((await posted).postDataJSON()).toMatchObject(VISITOR);
      expect(errors).toEqual([]);
    });

    test('Tab reaches the terminal before any scroll, and no key is lost as the code lands', async ({
      page,
      browserName,
    }) => {
      const errors = collectErrors(page);
      const shell = await holdIsland(page, SHELL);
      await openUnscrolled(page);
      const input = page.locator(SHELL_INPUT);
      await tabTo(page, browserName, input);
      await expect.poll(() => shell.asked(SHELL)).toBe(1);

      await typeAcrossArrival(input, LONG_COMMAND, shell.release);
      await waitForHydration(page, SHELL.server);

      await expect(input).toBeFocused();
      await expect(input).toHaveValue(LONG_COMMAND);
      await input.press('Enter');
      await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
      await expect(page.locator(PROMPT_LINE)).toContainText(LONG_COMMAND);
      expect(errors).toEqual([]);
    });

    test('Tab reaches the contact form before any scroll, and no key is lost as the code lands', async ({
      page,
      browserName,
    }) => {
      const errors = collectErrors(page);
      const form = await holdIsland(page, FORM);
      await openUnscrolled(page);
      const name = page.locator(NAME_FIELD);
      await tabTo(page, browserName, name);
      await expect.poll(() => form.asked(FORM)).toBe(1);

      await typeAcrossArrival(name, LONG_COMMAND, form.release);
      await waitForHydration(page, FORM.server);

      await expect(name).toBeFocused();
      await expect(name).toHaveValue(LONG_COMMAND);
      expect(errors).toEqual([]);
    });

    test('typing in the terminal right after a fast scroll loses no key', async ({ page }) => {
      const errors = collectErrors(page);
      const shell = await holdIsland(page, SHELL);
      await openUnscrolled(page);
      await bringNear(page, SHELL);
      const input = page.locator(SHELL_INPUT);
      await input.click();

      await typeAcrossArrival(input, LONG_COMMAND, shell.release);
      await waitForHydration(page, SHELL.server);

      await expect(input).toHaveValue(LONG_COMMAND);
      await input.press('Enter');
      await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
      await expect(page.locator(PROMPT_LINE)).toContainText(LONG_COMMAND);
      expect(errors).toEqual([]);
    });

    test('arrow keys on a command button move along the row once the code lands', async ({
      page,
      browserName,
    }) => {
      const shell = await holdIsland(page, SHELL);
      await openUnscrolled(page);
      const buttons = page.locator('[data-testid="shell-commands"] [data-cmd]');
      await tabTo(page, browserName, buttons.first());
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => shell.asked(SHELL)).toBe(1);

      shell.release();
      await waitForHydration(page, SHELL.server);

      await expect(buttons.nth(1)).toBeFocused();
    });

    test('Enter activates the command selected by an arrow while loading', async ({
      page,
      browserName,
    }) => {
      const shell = await holdIsland(page, SHELL);
      await openUnscrolled(page);
      await tabTo(page, browserName, page.locator(commandButton(ShellCommand.Help)));
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect.poll(() => shell.asked(SHELL)).toBe(1);

      shell.release();
      await waitForHydration(page, SHELL.server);

      await expect(page.locator(SHELL_INPUT)).toHaveValue(ShellCommand.WhoIs);
      await expect(page.locator(SHELL_INPUT)).toBeFocused();
    });

    test('a cancelled press on another command does not inherit a pending Enter', async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'WebKit does not focus buttons on pointer down');
      const shell = await holdIsland(page, SHELL);
      await openUnscrolled(page);
      await bringNear(page, SHELL);
      const input = page.locator(SHELL_INPUT);
      await input.fill(DRAFT);
      await tabTo(page, browserName, page.locator(commandButton(ShellCommand.Help)));
      await page.keyboard.press('Enter');
      const other = page.locator(commandButton(ShellCommand.WhoIs));
      await other.hover();
      await page.mouse.down();
      await page.mouse.move(0, 0);
      await page.mouse.up();
      await expect(other).toBeFocused();

      shell.release();
      await waitForHydration(page, SHELL.server);
      await settleFrames(page);

      await expect(other).toBeFocused();
      await expect(input).toHaveValue(DRAFT);
      await expect(page.locator(PROMPT_LINE)).toHaveCount(0);
    });

    test('a command button clicked before the code arrives never takes the reader from the form', async ({
      page,
    }) => {
      const shell = await holdIsland(page, SHELL);
      await openUnscrolled(page);
      await bringNear(page, SHELL);
      await page.locator(commandButton(ShellCommand.Help)).click();
      await bringNear(page, FORM);
      const name = page.locator(NAME_FIELD);
      await name.click();
      await name.pressSequentially(VISITOR.name);

      shell.release();
      await waitForHydration(page, SHELL.server);

      await expect(page.locator(SHELL_INPUT)).toHaveValue(ShellCommand.Help);
      await expect(name).toBeFocused();
      await expect(name).toHaveValue(VISITOR.name);
      await expect(name).toBeInViewport();
    });
  });

  test('a message sent before the code arrives never takes the reader from the terminal', async ({
    page,
  }) => {
    const form = await holdIsland(page, FORM);
    await openUnscrolled(page);
    await bringNear(page, FORM);
    await page.locator(NAME_FIELD).fill(VISITOR.name);
    await page.locator(EMAIL_FIELD).fill(VISITOR.email);
    await page.locator(MESSAGE_FIELD).fill(VISITOR.message);
    await page.locator(SEND).click();
    await bringNear(page, SHELL);
    const input = page.locator(SHELL_INPUT);
    await input.click();
    await input.pressSequentially(COMMAND);

    form.release();
    await expect(page.locator('[data-testid="contact-success"]')).toBeAttached();

    await expect(input).toBeFocused();
    await expect(input).toHaveValue(COMMAND);
  });

  test.describe('while neither chunk has been asked for', () => {
    test.use({ viewport: VIEWPORTS.PHONE });

    test('changes to the page around them keep the server markup', async ({ page }) => {
      const errors = collectErrors(page);
      const chunks = await routeIslands(page);
      await openSettled(page);
      const nodes = [await serverNode(page, SHELL), await serverNode(page, FORM)];

      await openSectionMenu(page);
      await page.keyboard.press('Escape');
      await page.evaluate(() => window.history.replaceState(null, '', '#sec-readme'));
      await page.context().setOffline(true);
      await page.context().setOffline(false);
      await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
      await expectStableFor(async () => errors.length);
      expect(chunks.counts()).toEqual([0, 0]);
      await page.setViewportSize(VIEWPORTS.DESKTOP);
      await waitForHydration(page, SHELL.server);

      expect(errors).toEqual([]);
      expect(await isSameNode(page, SHELL, nodes[0] as ElementHandle)).toBe(true);
      expect(await isSameNode(page, FORM, nodes[1] as ElementHandle)).toBe(true);
      expect(errors).toEqual([]);
    });
  });

  test.describe('after a same-page link', () => {
    test.use({ viewport: VIEWPORTS.PHONE });

    test('going back and forward keeps the server markup of both', async ({ page }) => {
      const errors = collectErrors(page);
      const chunks = await routeIslands(page);
      await openSettled(page);
      const nodes = [await serverNode(page, SHELL), await serverNode(page, FORM)];

      await page.evaluate(() => {
        window.location.hash = 'sec-readme';
      });
      for (const island of ISLANDS) await waitForHydration(page, island.server);
      await expect(page).toHaveURL('/#sec-readme');
      await page.goBack();
      await expect(page).toHaveURL('/');
      await page.goForward();
      await expect(page).toHaveURL('/#sec-readme');
      await expectStableFor(async () => errors.length);

      for (const [index, island] of ISLANDS.entries()) {
        expect(await isSameNode(page, island, nodes[index] as ElementHandle), island.name).toBe(
          true,
        );
      }
      expect(chunks.counts()).toEqual([1, 1]);
      expect(errors).toEqual([]);
    });
  });

  test('a visitor with motion off gets the same page as before', async ({ page }) => {
    await page.addInitScript(([key, off]) => window.localStorage.setItem(key, off), [
      MOTION_STORAGE_KEY,
      MOTION_CHOICE.off,
    ] as const);
    const chunks = await routeIslands(page);
    await openSettled(page);

    for (const island of ISLANDS) await waitForHydration(page, island.server);
    expect(chunks.counts()).toEqual([1, 1]);
    await expect(page.locator(PLACEHOLDER)).not.toHaveText('');
  });

  test('a visitor who loses the network keeps the form, and it loads when the network returns', async ({
    context,
    page,
  }) => {
    const chunks = await routeIslands(page);
    await openSettled(page);
    const node = await serverNode(page, FORM);

    await context.setOffline(true);
    await bringNear(page, FORM);
    await page.locator(NAME_FIELD).fill(VISITOR.name);
    await expectStableFor(async () => chunks.asked(FORM));

    expect(chunks.asked(FORM)).toBe(0);
    expect(await isSameNode(page, FORM, node)).toBe(true);
    const line = page.getByText(ERRORS.waitingForNetwork);
    await expect(line).toBeVisible();
    await expect(line).toHaveAttribute('aria-live', 'polite');
    expect(await coveredBy(page, FORM, line)).toEqual([]);
    await expectBetween(page, line, SUBMIT_ROW);
    await context.setOffline(false);
    await waitForHydration(page, FORM.server);
    await expect(line).toHaveCount(0);
    await expect(page.locator(NAME_FIELD)).toHaveValue(VISITOR.name);
  });

  test('a command entered offline says it waits, covers nothing, and runs when the network returns', async ({
    context,
    page,
  }) => {
    await page.setViewportSize(VIEWPORTS.PHONE);
    await routeIslands(page);
    await openSettled(page);
    await context.setOffline(true);
    await bringNear(page, SHELL);
    const fieldTop = () =>
      page.locator(SHELL_INPUT).evaluate((field) => field.getBoundingClientRect().top + scrollY);
    const before = await fieldTop();
    const line = page.getByText(ERRORS.waitingForNetwork);
    await expect(line).toHaveCount(0);

    await page.locator(SHELL_INPUT).fill(COMMAND);
    await page.locator(SHELL_INPUT).press('Enter');
    await expect(line).toBeVisible();
    expect(await fieldTop()).toBe(before);
    expect(await coveredBy(page, SHELL, line)).toEqual([]);
    await expectBetween(page, line, PROMPT);

    await context.setOffline(false);
    await expect(line).toHaveCount(0);
    await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
    await expect(page.locator(PROMPT_LINE)).toContainText(COMMAND);
  });

  test('a failed load keeps what was typed and loads again in place', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.PHONE);
    const chunks = await routeIslands(page);
    chunks.fail(SHELL, ATTEMPTS_PER_LOAD);
    await openUnscrolled(page);
    const node = await serverNode(page, SHELL);
    await bringNear(page, SHELL);
    await page.locator(SHELL_INPUT).fill(DRAFT);
    const retry = page.getByRole('button', { name: ERRORS.retryLabel });
    await expect(retry).toBeVisible();
    expect(chunks.asked(SHELL)).toBe(ATTEMPTS_PER_LOAD);
    expect(await isSameNode(page, SHELL, node)).toBe(true);
    await expect(page.locator(SHELL_INPUT)).toHaveValue(DRAFT);
    const box = page.locator(SHELL.section).getByRole('alert');
    await expect(box).toContainText(ERRORS.notLoaded.terminal);
    await expect(box).toContainText(ERRORS.typedKept);
    await expectBetween(page, box, PROMPT);
    await expect(page.locator(SHELL_CURSOR)).toBeHidden();

    await retry.click();

    await waitForHydration(page, SHELL.server);
    expect(chunks.asked(SHELL)).toBe(ATTEMPTS_PER_LOAD + 1);
    expect(await isSameNode(page, SHELL, node)).toBe(true);
    await expect(retry).toHaveCount(0);
    await expect(page.locator(SHELL_INPUT)).toHaveValue(DRAFT);
    await expect(page.locator(SHELL_INPUT)).toBeFocused();
  });

  test('retry reveals a field behind the fixed header', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    const chunks = await routeIslands(page);
    chunks.fail(FORM, ATTEMPTS_PER_LOAD);
    await openUnscrolled(page);
    await bringNear(page, FORM);
    const name = page.locator(NAME_FIELD);
    await name.fill(VISITOR.name);
    const retry = page.getByRole('button', { name: ERRORS.retryLabel });
    await expect(retry).toBeVisible();
    await name.evaluate((input) => {
      window.scrollBy({ top: input.getBoundingClientRect().top - 10, behavior: 'instant' });
    });
    await settleFrames(page);
    const exposed = () =>
      name.evaluate((field) => {
        const rect = field.getBoundingClientRect();
        return (
          document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === field
        );
      });
    await expect(name).toBeInViewport({ ratio: 1 });
    expect(await exposed()).toBe(false);
    chunks.hold(FORM);
    releaseHeldChunks.set(page, chunks.release);

    await retry.press('Enter');
    await expect(name).toBeFocused();
    await expect.poll(exposed).toBe(true);

    chunks.release();
    await waitForHydration(page, FORM.server);
    await expect(name).toHaveValue(VISITOR.name);
    expect(await exposed()).toBe(true);
  });

  test('retry brings the focused contact field back into view', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.ZOOM_200_SMALL);
    const chunks = await routeIslands(page);
    chunks.fail(FORM, ATTEMPTS_PER_LOAD);
    await openUnscrolled(page);
    const node = await serverNode(page, FORM);
    await bringNear(page, FORM);
    const name = page.locator(NAME_FIELD);
    await name.fill(VISITOR.name);
    const retry = page.getByRole('button', { name: ERRORS.retryLabel });
    await scrollToCenter(retry);
    await expect(name).not.toBeInViewport();
    chunks.hold(FORM);
    releaseHeldChunks.set(page, chunks.release);

    await retry.press('Enter');
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport();
    chunks.release();
    await waitForHydration(page, FORM.server);
    expect(await isSameNode(page, FORM, node)).toBe(true);
    await expect(name).toHaveValue(VISITOR.name);
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport();
  });

  test('a load that fails twice leaves a reload that says what it loses', async ({ page }) => {
    const chunks = await routeIslands(page);
    chunks.fail(FORM, Number.POSITIVE_INFINITY);
    await openUnscrolled(page);
    await bringNear(page, FORM);
    await page.locator(NAME_FIELD).fill(VISITOR.name);

    await page.getByRole('button', { name: ERRORS.retryLabel }).click();

    const box = page.getByRole('alert').filter({ hasText: ERRORS.componentExplanation });
    await expect(box).toBeVisible();
    await expect(box.getByRole('button', { name: ERRORS.reloadLabel })).toBeVisible();
    await expect(box).toContainText(ERRORS.notLoaded.form);
    await expectBetween(page, box, SUBMIT_ROW);
    await expect(page.locator(NAME_FIELD)).toHaveValue(VISITOR.name);
    expect(
      await page.evaluate(
        (name) =>
          [localStorage, sessionStorage].some((store) => JSON.stringify(store).includes(name)),
        VISITOR.name,
      ),
    ).toBe(false);
  });

  async function jumpFromMenu(page: Page, island: Island): Promise<void> {
    await openSectionMenu(page);
    await page
      .locator(SECTION_NAV)
      .getByRole('link', { name: island.menuLabel, exact: true })
      .click();
    await expect(page.locator(island.section)).toBeFocused();
    await waitForHydration(page, island.server);
  }

  function clickLeavingFocus(control: Locator): Promise<void> {
    return control.evaluate((element: HTMLElement) => element.click());
  }

  test('after a menu jump, a command clicked without taking focus runs on Enter', async ({
    page,
  }) => {
    await openUnscrolled(page);
    await jumpFromMenu(page, SHELL);

    await clickLeavingFocus(page.locator(commandButton(ShellCommand.Help)));
    await expect(page.locator(SHELL_INPUT)).toHaveValue(ShellCommand.Help);
    await expect(page.locator(SHELL_INPUT)).toBeFocused();
    await page.keyboard.press('Enter');

    await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
  });

  test('after a menu jump, Send that takes no focus still moves it to the summary', async ({
    page,
  }) => {
    await openUnscrolled(page);
    await jumpFromMenu(page, FORM);

    await clickLeavingFocus(page.locator(SEND));

    await expect(page.locator(FORM.section).getByRole('alert')).toBeFocused();
  });

  test('a connection that drops under a load keeps the markup, and loads when it returns', async ({
    context,
    page,
  }) => {
    const chunks = await holdIsland(page, FORM);
    chunks.fail(FORM, ATTEMPTS_PER_LOAD);
    await openUnscrolled(page);
    const node = await serverNode(page, FORM);
    await bringNear(page, FORM);
    await expect.poll(() => chunks.asked(FORM)).toBe(1);

    await context.setOffline(true);
    chunks.release();
    await expect.poll(() => chunks.asked(FORM)).toBe(ATTEMPTS_PER_LOAD);
    await expectStableFor(async () => chunks.asked(FORM));
    await expect(page.locator(FORM.section).getByRole('alert')).toHaveCount(0);
    expect(await isSameNode(page, FORM, node)).toBe(true);

    await context.setOffline(false);
    await waitForHydration(page, FORM.server);
  });

  test('a click made before a failed load is dropped once the reader types something else', async ({
    page,
  }) => {
    const chunks = await routeIslands(page);
    chunks.fail(SHELL, ATTEMPTS_PER_LOAD);
    await openUnscrolled(page);
    await bringNear(page, SHELL);
    await page.locator(commandButton(ShellCommand.Help)).click();
    const retry = page.getByRole('button', { name: ERRORS.retryLabel });
    await expect(retry).toBeVisible();
    await page.locator(SHELL_INPUT).fill(DRAFT);

    await retry.click();

    await waitForHydration(page, SHELL.server);
    await expectStableFor(() => page.locator(PROMPT_LINE).count());
    await expect(page.locator(SHELL_INPUT)).toHaveValue(DRAFT);
    await expect(page.locator(PROMPT_LINE)).toHaveCount(0);
  });

  test('a failed load with nothing typed keeps the click, and a retry runs it', async ({
    page,
  }) => {
    const chunks = await routeIslands(page);
    chunks.fail(SHELL, ATTEMPTS_PER_LOAD);
    await openUnscrolled(page);
    const node = await serverNode(page, SHELL);
    await bringNear(page, SHELL);
    await page.locator(commandButton(ShellCommand.Help)).click();
    const retry = page.getByRole('button', { name: ERRORS.retryLabel });
    await expect(retry).toBeVisible();
    const box = page.locator(SHELL.section).getByRole('alert');
    await expect(box).toContainText(ERRORS.notLoaded.terminal);
    await expect(box).not.toContainText(ERRORS.typedKept);
    expect(await isSameNode(page, SHELL, node)).toBe(true);
    expect(await coveredBy(page, SHELL, box)).toEqual([]);

    await retry.click();

    await waitForHydration(page, SHELL.server);
    await expect(page.locator(SHELL_INPUT)).toHaveValue(ShellCommand.Help);
    await expect(page.getByText(ERRORS.readyAnnouncement)).toHaveAttribute('aria-live', 'polite');
  });

  test('keyboard retry runs Help once and keeps the draft typed before activation', async ({
    page,
    browserName,
  }) => {
    const chunks = await holdIsland(page, SHELL);
    chunks.fail(SHELL, ATTEMPTS_PER_LOAD);
    await openUnscrolled(page);
    await bringNear(page, SHELL);
    const input = page.locator(SHELL_INPUT);
    await input.fill(DRAFT);
    await tabTo(page, browserName, page.locator(commandButton(ShellCommand.Help)));
    await page.keyboard.press('Enter');
    chunks.release();
    const retry = page.getByRole('button', { name: ERRORS.retryLabel });
    await expect(retry).toBeVisible();

    await retry.press('Enter');

    await waitForHydration(page, SHELL.server);
    await expect(page.locator(PROMPT_LINE)).toHaveCount(1);
    await expect(page.locator(PROMPT_LINE)).toContainText(ShellCommand.Help);
    await expect(input).toHaveValue(DRAFT);
    await expect(input).toBeFocused();
  });

  test('Enter on Help before a failed load replays Help once after Enter on Retry', async ({
    page,
    browserName,
  }) => {
    const chunks = await holdIsland(page, SHELL);
    chunks.fail(SHELL, ATTEMPTS_PER_LOAD);
    await openUnscrolled(page);
    const node = await serverNode(page, SHELL);
    const help = commandButton(ShellCommand.Help);
    await tabTo(page, browserName, page.locator(help));
    const activations = await page.evaluateHandle((selector) => {
      const clicks = { count: 0 };
      document.addEventListener(
        'click',
        (event) => {
          if (event.target instanceof Element && event.target.closest(selector)) clicks.count += 1;
        },
        { capture: true },
      );
      return clicks;
    }, help);

    await page.keyboard.press('Enter');
    expect(await activations.jsonValue()).toEqual({ count: 1 });
    chunks.release();
    const retry = page.getByRole('button', { name: ERRORS.retryLabel });
    await expect(retry).toBeVisible();
    expect(chunks.asked(SHELL)).toBe(ATTEMPTS_PER_LOAD);
    expect(await isSameNode(page, SHELL, node)).toBe(true);

    await retry.press('Enter');

    await waitForHydration(page, SHELL.server);
    await expect(page.locator(SHELL_INPUT)).toHaveValue(ShellCommand.Help);
    expect(await activations.jsonValue()).toEqual({ count: 2 });
  });

  test('a browser that cannot watch the screen loads both at once', async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'IntersectionObserver');
    });
    const chunks = await routeIslands(page);
    await openSettled(page);

    for (const island of ISLANDS) await waitForHydration(page, island.server);
    expect(chunks.counts()).toEqual([1, 1]);
  });
});
