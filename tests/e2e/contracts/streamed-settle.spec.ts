import { stripVTControlCharacters } from 'node:util';
import { gotoHydrated, MENU_TRIGGER } from '@/tests/e2e/_helpers/hydration';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import {
  gotoSettled,
  PENDING_STREAMED,
  selfHostedFaceStatuses,
} from '@/tests/e2e/_helpers/streamed';
import { type BrowserContext, expect, type Page, test } from '@/tests/e2e/_helpers/test';

const BOUNDARY_SWAP = /\$RC\("(B:[^"]+)"([^)]*)\)/g;
const STREAM_ASSERTION =
  /the streamed boundaries must swap in before the page is measured:[\s\S]*^Expected: 0$[\s\S]*^Received: 1$/m;

type HeldSwapWindow = {
  __heldSwaps: Array<() => void>;
  __swapsReleased: boolean;
  __registerLateSwap?: () => void;
};

test.describe('settling the streamed boundaries', { tag: '@cross-browser' }, () => {
  test.afterEach(({ context }) => drainRoutes(context));

  test('gotoSettled stays pending until every held boundary swaps in', async ({
    context,
    page,
  }) => {
    await context.route(
      (url) => url.pathname.startsWith(SCRIPT_CHUNK_PATH) && url.pathname.endsWith('.js'),
      (route) => route.abort(),
    );
    let boundaryIds: string[] = [];
    await context.route('/', async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      boundaryIds = Array.from(html.matchAll(BOUNDARY_SWAP), ([, id]) => id).filter(
        (id) => id !== undefined,
      );
      const lastId = boundaryIds.at(-1);
      const body = html.replace(BOUNDARY_SWAP, (_, id: string, rest: string) => {
        const swap = `$RC(${JSON.stringify(id)}${rest})`;
        const register = `window.__swapsReleased?${swap}:(window.__heldSwaps=window.__heldSwaps||[]).push(()=>${swap})`;
        return id === lastId ? `window.__registerLateSwap=()=>${register}` : register;
      });
      await route.fulfill({ response, body });
    });

    let settled = false;
    const navigation = gotoSettled(page, '/').then(() => {
      settled = true;
    });
    void navigation.catch(() => undefined);

    await expect(
      page.locator(PENDING_STREAMED),
      'the held swap must leave a fallback in the DOM, or this test proves nothing',
    ).not.toHaveCount(0);
    expect(boundaryIds.length, 'the real response must have early and late swaps').toBeGreaterThan(
      1,
    );
    const boundaries = page.locator(
      boundaryIds.map((id) => `template[id=${JSON.stringify(id)}]`).join(', '),
    );
    await expect(boundaries).toHaveCount(boundaryIds.length);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const fixture = window as unknown as HeldSwapWindow;
          return fixture.__registerLateSwap ? fixture.__heldSwaps.length : 0;
        }),
      )
      .toBe(boundaryIds.length - 1);
    expect(settled, 'gotoSettled returned while a fallback was still in the DOM').toBe(false);

    await page.evaluate(() => {
      const fixture = window as unknown as HeldSwapWindow;
      fixture.__swapsReleased = true;
      for (const swap of fixture.__heldSwaps.splice(0)) swap();
    });
    await expect(boundaries).toHaveCount(1);
    await expect(page.locator(`template[id=${JSON.stringify(boundaryIds.at(-1))}]`)).toHaveCount(1);
    expect(settled, 'gotoSettled returned before the last held swap').toBe(false);

    await page.evaluate(() => (window as unknown as HeldSwapWindow).__registerLateSwap?.());
    await expect(boundaries, 'a swap registered after release must still run').toHaveCount(0);
    await navigation;

    expect(settled).toBe(true);
    await expect(page.locator(PENDING_STREAMED)).toHaveCount(0);
    await expect(page.locator('.measured-heading').first()).toBeAttached();
  });

  test('gotoSettled rejects when only the last boundary stays pending', async ({
    context,
    page,
  }) => {
    await context.route('/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html>
          <template id="B:early"></template>
          <template id="B:last"></template>
          <h1 hidden>Early streamed content</h1>`,
      }),
    );

    const navigation = gotoSettled(page, '/').catch((error: unknown) => error);
    const pending = page.locator(PENDING_STREAMED);
    await expect(pending).toHaveCount(2);
    await page.evaluate(() => {
      document.getElementById('B:early')?.remove();
      document.querySelector('h1')?.removeAttribute('hidden');
    });
    await expect(page.getByRole('heading', { name: 'Early streamed content' })).toBeVisible();
    await expect(pending).toHaveCount(1);
    await expect(page.locator('template[id="B:last"]')).toBeAttached();

    const outcome = await navigation;
    expect(outcome, 'the last pending boundary must make gotoSettled reject').toBeInstanceOf(Error);
    expect(stripVTControlCharacters(String(outcome))).toMatch(STREAM_ASSERTION);
  });
});

const SETTLE_BUDGET_MS = 5_000;
const LOW_PRIORITY_SCRIPT = /<link rel="preload" as="script" fetchPriority="low" href="([^"]+)"/;

async function stallUntilReleased(context: BrowserContext, pattern: string): Promise<() => void> {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await context.route(pattern, async (route) => {
    await released;
    await route.abort();
  });
  return release;
}

test.describe('settling while a subresource never answers', { tag: '@cross-browser' }, () => {
  let release: () => void = () => undefined;

  test.afterEach(async ({ context }) => {
    release();
    await drainRoutes(context);
  });

  async function settleWithinBudget(page: Page): Promise<void> {
    const started = Date.now();
    await gotoSettled(page, '/');
    expect(
      Date.now() - started,
      'gotoSettled waited on a subresource the measurement does not need',
    ).toBeLessThan(SETTLE_BUDGET_MS);
    await expect(page.locator(PENDING_STREAMED)).toHaveCount(0);
    const box = await page.locator('#main-content').boundingBox();
    expect(box, 'the page must be laid out and measurable').not.toBeNull();
    const statuses = await selfHostedFaceStatuses(page);
    expect(statuses.length, 'the page must declare self-hosted font faces').toBeGreaterThan(0);
    expect(
      statuses.every((status) => status === 'loaded'),
      `every self-hosted font face must be loaded when the page is measured, got ${statuses}`,
    ).toBe(true);
  }

  test('a manifest that never answers does not hold the navigation', async ({ context, page }) => {
    release = await stallUntilReleased(context, '**/site.webmanifest');

    await settleWithinBudget(page);
  });

  test('a low-priority script chunk that never answers does not hold the navigation', async ({
    context,
    page,
    request,
  }) => {
    const html = await (await request.get('/')).text();
    const href = LOW_PRIORITY_SCRIPT.exec(html)?.[1];
    expect(href, 'the document must preload a low-priority script chunk').toBeDefined();
    release = await stallUntilReleased(context, `**${href}`);

    await settleWithinBudget(page);
  });
});

const SCRIPT_CHUNK_DELAY_MS = 3_000;
const SCRIPT_CHUNK_PATH = '/_next/static/chunks/';

test.describe('interacting while the script chunks arrive late', { tag: '@cross-browser' }, () => {
  let delayedChunks = 0;

  test.beforeEach(async ({ context }) => {
    delayedChunks = 0;
    await context.route(
      (url) => url.pathname.startsWith(SCRIPT_CHUNK_PATH) && url.pathname.endsWith('.js'),
      async (route) => {
        delayedChunks += 1;
        await new Promise((resolve) => setTimeout(resolve, SCRIPT_CHUNK_DELAY_MS));
        await route.continue();
      },
    );
  });

  test.afterEach(({ context }) => drainRoutes(context));

  test('the section menu opens on the first click once the trigger has hydrated', async ({
    page,
  }) => {
    await gotoHydrated(page, '/', MENU_TRIGGER);
    const trigger = page
      .getByRole('button', { name: 'Open menu', exact: true })
      .locator('visible=true');
    await trigger.click();

    await expect(
      page.locator('#section-drawer'),
      'a click before React attaches its handlers is lost: the interaction must wait for hydration',
    ).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(
      delayedChunks,
      'the delay must have held script requests, or this test proves nothing',
    ).toBeGreaterThan(0);
  });
});
