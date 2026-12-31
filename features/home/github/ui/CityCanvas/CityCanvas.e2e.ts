import type { ElementHandle } from '@playwright/test';
import { layout } from '@/features/home/github/engine/layout';
import { type CityPull, readCity } from '@/features/home/github/model/city-record';
import {
  button,
  COUNTING,
  DRAW_TIMEOUT_MS,
  expectBackAt,
  expectMovedFrom,
  expectViewBack,
  freePoint,
  open,
  openStill,
  repoPlaces,
  STAGE,
  screenOf,
  settledView,
  step,
  TIPS,
  WORDS,
  waitForCityFrame,
  waitForPicture,
} from '@/tests/e2e/_helpers/city-view';
import { settleFrames, VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { waitForSameReading } from '@/tests/e2e/_helpers/observe-window';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, type Locator, type Page, test } from '@/tests/e2e/_helpers/test';

const STILL_WINDOW_MS = 1_000;
const LEAST_BUILT_PIXELS = 5_000;
const CARD_SHARE = 0.6;
const SWIPE_PX = 300;
const SWIPE_STEPS = 12;
const TOUCH_SLOP_PX = 20;
const SHOWN_TOO_LITTLE = 0.05;
const SHOWN_ENOUGH = 0.2;
const LAPTOP = { width: WIDTH.DESKTOP, height: 800 } as const;
const ON_SCREEN_SIZES = [{ width: WIDTH.LAPTOP_16_INCH, height: 857 }, LAPTOP] as const;
const TOUR_SIZES = [{ width: WIDTH.LAPTOP_14_INCH, height: 799 }, LAPTOP, VIEWPORTS.PHONE] as const;
const TOUR_WATCH_MS = 11_000;
const TOUR_SAMPLE_MS = 250;
const HELD_CARD_MS = 6_500;
const TAP_COLUMNS = [0.5, 0.35, 0.65, 0.2, 0.8] as const;
const TAP_ROWS = [0.5, 0.4, 0.6, 0.3, 0.7] as const;
const BUTTONS = '#sec-github .city-nav button';
const CONTROLS = '#sec-github :is(button, input, a[href], [tabindex="0"]):visible';
const BAR_MOVES = [WORDS.closer, WORDS.farther] as const;
const TURN_MOVES = [WORDS.turnLeft, WORDS.turnRight, WORDS.tiltUp, WORDS.tiltDown] as const;
const WALK_MOVES = [WORDS.left, WORDS.right, WORDS.ahead, WORDS.back] as const;
const PAD_MOVES = [...TURN_MOVES, ...WALK_MOVES] as const;
const MOVE_GROUPS = [
  ['zoom', BAR_MOVES],
  ['turn', TURN_MOVES],
  ['walk', WALK_MOVES],
] as const;
const DRAG_PX = 160;
const DRAG_STEPS = 8;
const OFF_CENTRE_SHARE = 0.2;
const FACED_SHARE = 0.15;
const TARGET_PX = 44;
const CHART_GAP_PX = { wide: 96, narrow: 48 } as const;
const GAP_SIZES = [VIEWPORTS.DESKTOP, LAPTOP, VIEWPORTS.PHONE, VIEWPORTS.PHONE_NARROW] as const;
const TIP_GONE_WITHIN_MS = 1_500;

async function expectSceneWithoutPicture(page: Page): Promise<void> {
  await page.setViewportSize(VIEWPORTS.DESKTOP);
  await page.goto('/');
  await waitForHydration(page, '#sec-github');
  await scrollToCenter(page.locator('#sec-github'));
  await expect(page.locator(`${STAGE} .city-canvas`)).toHaveAttribute('data-city', 'none', {
    timeout: DRAW_TIMEOUT_MS,
  });
  await expect(page.locator(`${STAGE} canvas`)).toBeHidden();
  await expect(page.locator('#sec-github :is(button, input, [tabindex="0"]):visible')).toHaveCount(
    0,
  );
  await expect(page.locator('#sec-github h3')).toBeVisible();
  await expect(page.locator('#sec-github dl')).toBeVisible();
}

async function swipeUp(
  page: Page,
  from: { x: number; y: number },
  distance: number,
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove', moved: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [{ x: from.x, y: from.y - moved }],
    });
  await Promise.all([touch('touchStart', 0), touch('touchMove', distance / SWIPE_STEPS)]);
  for (let step = 2; step <= SWIPE_STEPS; step++)
    await touch('touchMove', (distance * step) / SWIPE_STEPS);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function tipsHaveRun(page: Page): Promise<void> {
  await expect(page.locator(TIPS)).toBeVisible({ timeout: DRAW_TIMEOUT_MS });
  await expect(page.locator(TIPS)).toBeHidden({ timeout: DRAW_TIMEOUT_MS });
}

test.describe('city picture', () => {
  test('draws near the viewport, reading the data once', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/city/')) requests.push(request.url());
    });
    const stage = await open(page);
    await waitForPicture(page, stage);
    await page.evaluate(() => window.scrollTo(0, 0));
    await scrollToCenter(stage);
    await waitForPicture(page, stage);
    expect(requests).toHaveLength(1);
  });

  test('holds one finished frame with motion off', async ({ page, isMobile }) => {
    await freezeMotion(page);
    const stage = await open(page, screenOf(isMobile));
    await waitForPicture(page, stage);
    const canvas = stage.locator('canvas');
    const picture = async () => (await canvas.screenshot()).toString('base64');
    await waitForSameReading(picture, STILL_WINDOW_MS, DRAW_TIMEOUT_MS);
  });

  test('steps through the pull requests from the keyboard', async ({ page }) => {
    const stage = await open(page);
    await waitForPicture(page, stage);
    const range = step(page);
    await range.focus();
    const newest = await range.getAttribute('aria-valuetext');
    await page.keyboard.press('ArrowLeft');
    await expect(range).not.toHaveAttribute('aria-valuetext', newest ?? '');
    const chosen = (await range.getAttribute('aria-valuetext'))?.split(' ')[0] ?? '';
    await expect(stage.locator('output')).toContainText(chosen);
  });

  test('gives the card room on a phone', async ({ page }) => {
    const stage = await open(page, VIEWPORTS.PHONE);
    await waitForPicture(page, stage);
    await step(page).focus();
    await page.keyboard.press('ArrowLeft');
    const card = stage.locator('.city-canvas-box');
    await expect(card).toBeVisible();
    const height = async (of: Locator) => (await of.boundingBox())?.height ?? 0;
    expect(await height(card)).toBeLessThan((await height(stage)) * CARD_SHARE);
  });

  test('holds the stage in place while the picture loads', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.PHONE);
    await page.goto('/');
    await waitForHydration(page, '#sec-github');
    const stage = page.locator(STAGE);
    const before = await stage.boundingBox();
    await scrollToCenter(stage);
    await waitForPicture(page, stage);
    const after = await stage.boundingBox();
    expect(after?.height).toBe(before?.height);
    expect(before?.height ?? 0).toBeGreaterThan(before?.width ?? 0);
  });

  test('keeps the scene readable without WebGL2', async ({ page }) => {
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
        return type === 'webgl2' ? null : get.call(this, type as '2d');
      } as typeof get;
    });
    await expectSceneWithoutPicture(page);
  });

  test('keeps the scene readable when the data does not arrive', async ({ page }) => {
    await page.route('**/api/city/**', (route) => route.abort());
    await expectSceneWithoutPicture(page);
  });
});

async function showOnlyTheTopOfTheStage(page: Page, share: number): Promise<void> {
  await page.locator(STAGE).evaluate((stage, visible) => {
    const { top, height } = stage.getBoundingClientRect();
    window.scrollBy({ top: top - window.innerHeight + height * visible, behavior: 'instant' });
  }, share);
}

test.describe('city construction', () => {
  test('begins only when the city itself is on the screen', async ({ page, isMobile }) => {
    await page.setViewportSize(screenOf(isMobile));
    await page.goto('/');
    await waitForHydration(page, '#sec-github');
    await showOnlyTheTopOfTheStage(page, SHOWN_TOO_LITTLE);
    const counting = page.locator(COUNTING);
    await expect(counting.first()).toHaveText('0', { timeout: DRAW_TIMEOUT_MS });
    await waitForSameReading(
      async () => counting.allTextContents().then((all) => all.join(' ')),
      STILL_WINDOW_MS * 3,
      DRAW_TIMEOUT_MS,
    );
    await expect(counting.first()).toHaveText('0');

    const stage = page.locator(STAGE);
    await scrollToCenter(stage);
    const { x, y } = await freePoint(page);
    await page.mouse.move(x, y);
    await expect(counting).toHaveCount(0, { timeout: DRAW_TIMEOUT_MS });
    await expectBuildings(page);
  });

  test('runs once, also after the city leaves the screen and changes size', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.DESKTOP);
    await page.goto('/');
    await waitForHydration(page, '#sec-github');
    const stage = page.locator(STAGE);
    await scrollToCenter(stage);
    await waitForCityFrame(page);
    await expect(page.locator(COUNTING)).toHaveCount(0, { timeout: DRAW_TIMEOUT_MS });

    const original = await page.evaluateHandle((selector) => {
      const canvas = document.querySelector<HTMLCanvasElement>(selector);
      if (!canvas) throw new Error('Missing city canvas');
      const section = canvas.closest<HTMLElement>('#sec-github');
      if (!section) throw new Error('The city must be in the GitHub section');
      new MutationObserver(() => {
        if (section.querySelector('[data-tally]')) section.dataset['restarted'] = '';
      }).observe(section, { childList: true, subtree: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
      return canvas;
    }, `${STAGE} canvas`);
    await page.setViewportSize({ ...VIEWPORTS.DESKTOP, width: VIEWPORTS.DESKTOP.width - 100 });
    await scrollToCenter(stage);
    await waitForCityFrame(page, { replacing: original });
    await expect(page.locator('#sec-github')).not.toHaveAttribute('data-restarted');
  });
});

async function restJustOffScreen(page: Page, size: { width: number; height: number }) {
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector('#sec-github [data-tally]')) {
        document.documentElement.dataset['counted'] = '';
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.setViewportSize(size);
  await page.goto('/');
  await waitForHydration(page, '#sec-github');
  await showOnlyTheTopOfTheStage(page, 0);
  await expect(page.locator(`${STAGE} canvas`)).toBeAttached({ timeout: DRAW_TIMEOUT_MS });
  return page.locator(STAGE);
}

const hasBegunToCount = () => {
  const first = document.querySelector('#sec-github [data-tally]');
  return document.documentElement.dataset['counted'] !== undefined && first?.textContent !== '0';
};

async function expectBuildings(page: Page, replacing?: ElementHandle): Promise<void> {
  await waitForCityFrame(page, { least: LEAST_BUILT_PIXELS, replacing });
}

async function expectTheCityBuilt(
  page: Page,
  stage: Locator,
  replacing?: ElementHandle,
): Promise<void> {
  await expect.poll(() => page.evaluate(hasBegunToCount), { timeout: DRAW_TIMEOUT_MS }).toBe(true);
  await expect(page.locator(COUNTING)).toHaveCount(0, { timeout: DRAW_TIMEOUT_MS });
  await scrollToCenter(stage);
  await expectBuildings(page, replacing);
  if (replacing) await expect(page.locator(COUNTING)).toHaveCount(0, { timeout: DRAW_TIMEOUT_MS });
}

const fifthOf = async (stage: Locator) => ((await stage.boundingBox())?.height ?? 0) * SHOWN_ENOUGH;

test.describe('city construction with a fifth of the picture on screen', () => {
  for (const size of ON_SCREEN_SIZES) {
    test(`runs after a wheel scroll at ${size.width}x${size.height}`, async ({
      page,
      browserName,
      isMobile,
    }) => {
      test.skip(browserName === 'webkit' && isMobile, 'mobile WebKit has no mouse wheel');
      const stage = await restJustOffScreen(page, size);
      await page.mouse.move(size.width / 2, size.height / 2);
      await page.mouse.wheel(0, await fifthOf(stage));
      await expectTheCityBuilt(page, stage);
    });

    test(`goes on through a resize at ${size.width}x${size.height}`, async ({
      page,
      browserName,
      isMobile,
    }) => {
      test.skip(browserName === 'webkit' && isMobile, 'mobile WebKit has no mouse wheel');
      const stage = await restJustOffScreen(page, size);
      await page.mouse.move(size.width / 2, size.height / 2);
      await page.mouse.wheel(0, await fifthOf(stage));
      await expect(page.locator('html')).toHaveAttribute('data-counted', '', {
        timeout: DRAW_TIMEOUT_MS,
      });
      const original = await stage.locator('canvas').elementHandle();
      await page.setViewportSize({ ...size, width: size.width - 100 });
      await expectTheCityBuilt(page, stage, original);
    });
  }

  test('runs on arrival by the section address', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.DESKTOP);
    await page.goto('/#sec-github');
    const stage = page.locator(STAGE);
    await expect(stage.locator('canvas')).toBeAttached({ timeout: DRAW_TIMEOUT_MS });
    await expect(page.locator(COUNTING)).toHaveCount(0, { timeout: DRAW_TIMEOUT_MS });
    await expectBuildings(page);
  });
});

test.describe('city tour', () => {
  test.slow();

  for (const size of TOUR_SIZES) {
    test(`shows every stop with its building in frame at ${size.width}x${size.height}`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile && size !== VIEWPORTS.PHONE, 'a phone has no laptop screen');
      const stage = await open(page, size);
      await waitForPicture(page, stage);
      await tipsHaveRun(page);
      const seen = await page.evaluate(
        async ([span, every]) => {
          const card = document.querySelector<HTMLElement>('#sec-github .city-canvas-box');
          const layer = card?.parentElement;
          const copy = document.querySelector<HTMLElement>('#sec-github [data-city-copy]');
          const stops = new Set<string>();
          let outside = 0;
          for (let at = 0; at < span; at += every) {
            await new Promise((next) => setTimeout(next, every));
            if (!card || !layer || layer.hidden) continue;
            const line = layer.querySelector<HTMLElement>('i');
            const [x = -1, y = -1] = (line?.style.transform.match(/-?[\d.]+/g) ?? []).map(Number);
            const floor = Math.min(layer.clientHeight, copy?.offsetTop || layer.clientHeight);
            if (x < 0 || x > layer.clientWidth || y < 0 || y > floor) outside++;
            stops.add(card.firstElementChild?.textContent ?? '');
          }
          return { stops: stops.size, outside };
        },
        [TOUR_WATCH_MS, TOUR_SAMPLE_MS] as const,
      );
      expect(seen.stops).toBeGreaterThan(1);
      expect(seen.outside).toBe(0);
    });
  }
});

test.describe('city picture without script', () => {
  test.use({ javaScriptEnabled: false });

  test('keeps the same composition over the plain frame', async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.DESKTOP);
    await page.goto('/');
    await expect(page.locator('#sec-github h3')).toBeVisible();
    await expect(page.locator('#sec-github dl')).toBeVisible();
    await expect(page.locator(`${STAGE} canvas`)).toHaveCount(0);
  });
});

test.describe('city picture under a finger', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('lets a vertical swipe that starts on it scroll the page', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'the swipe is sent through the DevTools protocol');
    const stage = await open(page, VIEWPORTS.PHONE);
    await waitForPicture(page, stage);
    const contact = await stage.locator('canvas').evaluateHandle((canvas) => {
      const first = { onCanvas: false };
      document.addEventListener(
        'pointerdown',
        (event) => {
          first.onCanvas =
            event.isTrusted && event.pointerType === 'touch' && event.target === canvas;
        },
        { capture: true, once: true },
      );
      return first;
    });
    const from = await freePoint(page);
    const before = await page.evaluate(() => window.scrollY);
    await swipeUp(page, from, SWIPE_PX);
    expect(await contact.jsonValue()).toEqual({ onCanvas: true });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
  });
});

async function expectPullFromCard(page: Page, card: Locator, act: () => Promise<void>) {
  const text = await card.locator(':first-child').first().innerText();
  const [, repo, number] = /^(\S+) #(\d+)/.exec(text) ?? [];
  if (!repo || !number) throw new Error(text);
  const path = repo.includes('/') ? repo : `erikunha/${repo}`;
  const [popup] = await Promise.all([page.waitForEvent('popup'), act()]);
  await expect(popup).toHaveURL(`https://github.com/${path}/pull/${number}`);
  await popup.close();
}

async function tapBuilding(page: Page, stage: Locator) {
  await expect(page.locator(COUNTING)).toHaveCount(0, { timeout: DRAW_TIMEOUT_MS });
  const canvas = stage.locator('canvas');
  const box = await canvas.boundingBox();
  const points = TAP_ROWS.flatMap((row) =>
    TAP_COLUMNS.map((column) => ({
      x: (box?.x ?? 0) + (box?.width ?? 0) * column,
      y: VIEWPORTS.PHONE.height * row,
    })),
  );
  const visit = button(page, WORDS.openPull);
  let chosen = false;
  for (const point of points) {
    await page.touchscreen.tap(point.x, point.y);
    await settleFrames(page);
    chosen = await visit.isVisible();
    if (chosen) break;
  }
  expect(chosen, 'a tap reached a building').toBe(true);
  const card = stage.locator('.city-canvas-box');
  await expect(card).toBeVisible();
  return { card, visit };
}

test.describe('a building chosen by touch', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('opens the displayed pull request by tapping the card', async ({ page }) => {
    await page.context().route('https://github.com/**', (route) => route.fulfill({ body: '' }));
    const stage = await open(page, VIEWPORTS.PHONE);
    await waitForPicture(page, stage);
    const { card } = await tapBuilding(page, stage);
    await expectPullFromCard(page, card, () => card.tap());
  });

  test('keeps its card after the finger leaves and opens from its button', async ({ page }) => {
    await page.context().route('https://github.com/**', (route) => route.abort());
    const stage = await open(page, VIEWPORTS.PHONE);
    await waitForPicture(page, stage);
    const { card, visit } = await tapBuilding(page, stage);
    const tapped = await card.textContent();
    await waitForSameReading(
      async () => (await card.textContent()) ?? '',
      HELD_CARD_MS,
      HELD_CARD_MS * 2,
    );
    await expect(card).toHaveText(tapped ?? '');

    const tappedOpen = page.waitForEvent('popup');
    await visit.tap();
    await (await tappedOpen).close();

    const keyedOpen = page.waitForEvent('popup');
    await visit.focus();
    await page.keyboard.press('Enter');
    expect(await keyedOpen).toBeTruthy();
  });

  test('touch then keyboard shows, announces and opens the slider choice', async ({ page }) => {
    await page
      .context()
      .route('https://github.com/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: '' }),
      );
    const [response, stage] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname.startsWith('/api/city/')),
      openStill(page, VIEWPORTS.PHONE),
    ]);
    const { card } = await tapBuilding(page, stage);
    const tapped = await card.locator(':first-child').first().innerText();
    const [first, next] = layout(readCity(await response.json()).pulls, true).all;
    if (!first || !next) throw new Error('The city needs two pull requests');
    const identity = ({ repo, number }: CityPull) => `${repo} #${number} `;
    const pull = tapped.startsWith(identity(next.pull)) ? first.pull : next.pull;
    expect(tapped).not.toContain(identity(pull));

    const range = step(page);
    await range.focus();
    await page.keyboard.press(pull === next.pull ? 'ArrowLeft' : 'End');
    await expect(range).toHaveAttribute('aria-valuetext', new RegExp(`^#${pull.number} `));
    await expect(card).toContainText(identity(pull));
    await expect(stage.getByRole('status')).toContainText(identity(pull));

    const opened = page.waitForEvent('popup');
    await page.keyboard.press('Enter');
    const popup = await opened;
    const repo = pull.repo.includes('/') ? pull.repo : `erikunha/${pull.repo}`;
    await expect(popup).toHaveURL(`https://github.com/${repo}/pull/${pull.number}`);
    await popup.close();
  });

  test('touch then resize dismisses the Open button after a rebuild', async ({ page }) => {
    const stage = await openStill(page, VIEWPORTS.PHONE);
    const { visit } = await tapBuilding(page, stage);
    const canvas = stage.locator('canvas');
    const width = await canvas.evaluate((node) => (node as HTMLCanvasElement).width);
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    await expect
      .poll(() => canvas.evaluate((node) => (node as HTMLCanvasElement).width))
      .not.toBe(width);
    await waitForPicture(page, stage);
    await expect(visit).toBeHidden();
  });
});

test.describe('city construction under a finger', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('runs after a touch scroll that leaves a fifth of the picture on screen', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'the swipe is sent through the DevTools protocol');
    const stage = await restJustOffScreen(page, VIEWPORTS.PHONE);
    const from = { x: VIEWPORTS.PHONE.width / 2, y: VIEWPORTS.PHONE.height / 2 };
    await swipeUp(page, from, (await fifthOf(stage)) + TOUCH_SLOP_PX);
    await expectTheCityBuilt(page, stage);
  });
});

async function gapToChart(page: Page): Promise<number> {
  const boxes = await Promise.all(
    (await page.locator(BUTTONS).all()).map((one) => one.boundingBox()),
  );
  const chart = await page.locator('#sec-github [data-city-copy]').boundingBox();
  return (chart?.y ?? 0) - Math.max(...boxes.flatMap((box) => (box ? [box.y + box.height] : [])));
}

test.describe('city controls on a still city', () => {
  test.slow();

  for (const [group, moves] of MOVE_GROUPS)
    for (const how of ['click', 'keyboard'] as const) {
      test(`moves the city from each ${group} button by ${how} and goes back to the opening view`, async ({
        page,
        isMobile,
      }) => {
        const stage = await openStill(page, screenOf(isMobile));
        const press = async (name: string) => {
          if (how === 'click') return button(page, name).click();
          await button(page, name).focus();
          await page.keyboard.press('Enter');
        };
        await press(WORDS.pad);
        await expect(button(page, WORDS.pad)).toHaveAttribute('aria-expanded', 'true');
        const opening = await settledView(stage);
        const places = await repoPlaces(stage);
        const home = button(page, WORDS.home);
        const reached = new Set<string>();
        for (const name of moves) {
          await press(name);
          await expect(home).toBeVisible();
          await expectMovedFrom(page, stage, opening);
          reached.add(await settledView(stage));
          await press(WORDS.home);
          await expect(home).toBeHidden();
          await expectBackAt(stage, places);
          await expectViewBack(page, stage, opening);
        }
        expect(reached.size).toBe(moves.length);
        await press(WORDS.pad);
        await expect(button(page, WORDS.pad)).toHaveAttribute('aria-expanded', 'false');
        await expect(button(page, WORDS.turnLeft)).toBeHidden();
      });
    }

  test('closes the move pad with Escape and returns to its button', async ({ page }) => {
    await openStill(page, VIEWPORTS.DESKTOP);
    await button(page, WORDS.pad).click();
    await button(page, WORDS.turnLeft).focus();
    await page.keyboard.press('Escape');
    await expect(button(page, WORDS.turnLeft)).toBeHidden();
    await expect(button(page, WORDS.pad)).toBeFocused();
  });

  test('turns on both axes under a drag', async ({ page }) => {
    const stage = await openStill(page, VIEWPORTS.DESKTOP);
    await settledView(stage);
    const opening = await repoPlaces(stage);
    const from = await freePoint(page);
    const reached: string[] = [];
    for (const [across, down] of [
      [DRAG_PX, 0],
      [0, DRAG_PX],
    ] as const) {
      const before = await settledView(stage);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + across, from.y + down, { steps: DRAG_STEPS });
      await page.mouse.up();
      await page.mouse.move(0, 0);
      await expectMovedFrom(page, stage, before);
      reached.push(await settledView(stage));
      await button(page, WORDS.home).click();
      await expectBackAt(stage, opening);
    }
    expect(reached[0]).not.toBe(reached[1]);
  });

  test('faces the village of a pressed name and goes back on a second press', async ({ page }) => {
    const stage = await openStill(page, VIEWPORTS.DESKTOP);
    const before = await settledView(stage);
    const opening = await repoPlaces(stage);
    const frame = await stage.locator('canvas').boundingBox();
    const middle = (frame?.x ?? 0) + (frame?.width ?? 0) / 2;
    const names = await stage.locator('.city-tag-repo.city-tag-first:visible').evaluateAll((tags) =>
      tags.map((tag) => {
        const box = tag.getBoundingClientRect();
        return { name: tag.getAttribute('aria-label') ?? '', at: box.left + box.width / 2 };
      }),
    );
    const [aside] = names.sort((a, b) => Math.abs(b.at - middle) - Math.abs(a.at - middle));
    expect(Math.abs((aside?.at ?? middle) - middle)).toBeGreaterThan(
      (frame?.width ?? 0) * OFF_CENTRE_SHARE,
    );
    const name = button(page, aside?.name ?? '');
    await name.click();
    await expect(name).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(async () => {
        const box = await name.boundingBox();
        return Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - middle);
      })
      .toBeLessThan((frame?.width ?? 0) * FACED_SHARE);
    await expectMovedFrom(page, stage, before);
    await name.click();
    await expect(name).toHaveAttribute('aria-pressed', 'false');
    await expectBackAt(stage, opening);
  });

  test('shows every tip at once and holds still with motion off', async ({ page }) => {
    await freezeMotion(page);
    const stage = await open(page);
    await expect(page.locator(`${TIPS} .city-tip`)).toHaveCount(4, { timeout: DRAW_TIMEOUT_MS });
    await settledView(stage);
  });

  for (const size of [VIEWPORTS.DESKTOP, VIEWPORTS.PHONE]) {
    test(`gives every control room and a focus ring at ${size.width}`, async ({ page }) => {
      const stage = await openStill(page, size);
      await button(page, WORDS.pad).focus();
      await page.keyboard.press('Enter');
      await button(page, WORDS.closer).focus();
      await page.keyboard.press('Enter');
      await expect(button(page, WORDS.home)).toBeVisible();
      await settledView(stage);
      const seen = await page.locator(CONTROLS).evaluateAll((nodes) =>
        (nodes as HTMLElement[]).map((node) => {
          const { width, height } = node.getBoundingClientRect();
          node.focus();
          const ringed = node.matches('.city-canvas-surface')
            ? (node.closest('.city-canvas')?.querySelector('.city-overlay') ?? node)
            : node;
          const { outlineStyle, outlineWidth } = getComputedStyle(ringed);
          return {
            control: node.getAttribute('aria-label') ?? node.textContent ?? node.tagName,
            ring: outlineStyle !== 'none' && Number.parseFloat(outlineWidth) > 0,
            width,
            height,
          };
        }),
      );
      expect(seen.length).toBeGreaterThan(BAR_MOVES.length + PAD_MOVES.length);
      expect(seen.filter((one) => !one.ring)).toEqual([]);
      expect(seen.filter((one) => Math.min(one.width, one.height) < TARGET_PX)).toEqual([]);
    });
  }

  for (const size of GAP_SIZES) {
    const least = size.width >= WIDTH.TABLET ? CHART_GAP_PX.wide : CHART_GAP_PX.narrow;

    test(`keeps its buttons clear of the chart at ${size.width}x${size.height}`, async ({
      page,
    }) => {
      await openStill(page, size);
      await expect.poll(() => gapToChart(page)).toBeGreaterThanOrEqual(least);
    });

    test(`keeps its open move pad clear of the chart at ${size.width}x${size.height}`, async ({
      page,
    }) => {
      await openStill(page, size);
      await button(page, WORDS.pad).click();
      await expect(button(page, WORDS.turnLeft)).toBeVisible();
      await expect.poll(() => gapToChart(page)).toBeGreaterThanOrEqual(least);
    });
  }
});

test.describe('city tips', () => {
  for (const gesture of ['pointer', 'key'] as const) {
    test(`plays its tips and ends them on a first ${gesture} gesture`, async ({
      page,
      isMobile,
    }) => {
      await open(page, screenOf(isMobile));
      const first = page.locator(`${TIPS} [data-gesture="turn"]`);
      await expect(first).toBeVisible({ timeout: DRAW_TIMEOUT_MS });
      const coarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
      await expect(first).toHaveText(WORDS.tips[coarse ? 'touch' : 'pointer'].turn);
      if (gesture === 'key') await page.keyboard.press('Escape');
      else {
        const at = await freePoint(page);
        await page.mouse.click(at.x, at.y);
      }
      await expect(page.locator(TIPS)).toBeHidden({ timeout: TIP_GONE_WITHIN_MS });
    });
  }
});

async function restOnBuilding(page: Page, stage: Locator): Promise<void> {
  const canvas = stage.locator('canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('The canvas needs a visible box');
  let pointed = false;
  for (const row of TAP_ROWS) {
    for (const column of TAP_COLUMNS) {
      await page.mouse.move(box.x + box.width * column, box.y + box.height * row);
      await settleFrames(page);
      pointed = await canvas.evaluate((node) => node.style.cursor === 'pointer');
      if (pointed) break;
    }
    if (pointed) break;
  }
  expect(pointed).toBe(true);
}

test.describe('city tour under a pointer', () => {
  test.slow();

  for (const target of ['building', 'card'] as const) {
    test(`opens the displayed pull request from the ${target}`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'the mouse opens a building directly');
      await page.context().route('https://github.com/**', (route) => route.fulfill({ body: '' }));
      const stage = await openStill(page, VIEWPORTS.DESKTOP);
      await settledView(stage);
      await restOnBuilding(page, stage);
      const card = stage.locator('.city-canvas-box');
      await expectPullFromCard(page, card, async () => {
        if (target === 'card') {
          const box = await card.boundingBox();
          if (!box) throw new Error('The card needs a visible box');
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 16 });
          expect(await card.evaluate((node) => node.matches(':hover'))).toBe(true);
        }
        await page.mouse.down();
        await page.mouse.up();
      });
    });
  }

  test('resumes the tour a minute after zooming', async ({ page }) => {
    await page.clock.install();
    const stage = await open(page);
    await waitForPicture(page, stage);
    await button(page, WORDS.closer).click();
    const home = stage.locator('.city-back');
    await expect(home).toBeVisible();
    await page.clock.fastForward(55_000);
    await expect(home).toBeVisible();
    await page.clock.fastForward(5_000);
    await expect(home).toBeHidden({ timeout: DRAW_TIMEOUT_MS });
    await expect(stage.locator('.city-canvas-box')).toBeVisible({ timeout: DRAW_TIMEOUT_MS });
  });

  test('a hover leaves the slider choice on the card until a click', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a touch device has no pointer to rest');
    await page.context().route('https://github.com/**', (route) => route.fulfill({ body: '' }));
    const [response, stage] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname.startsWith('/api/city/')),
      openStill(page, VIEWPORTS.DESKTOP),
    ]);
    const [first, next] = layout(readCity(await response.json()).pulls, false).all;
    if (!first || !next) throw new Error('The city needs two pull requests');
    const card = stage.locator('.city-canvas-box');
    await restOnBuilding(page, stage);
    const pointed = await card.locator(':first-child').first().innerText();
    const name = ({ repo, number }: CityPull) => `${repo} #${number} `;
    const pull = pointed.startsWith(name(first.pull)) ? next.pull : first.pull;
    const identity = name(pull);
    expect(pointed).not.toContain(identity);
    await page.mouse.move(0, 0);
    const range = step(page);
    await range.focus();
    await page.keyboard.press(pull === next.pull ? 'ArrowLeft' : 'End');
    await expect(card).toContainText(identity);
    await restOnBuilding(page, stage);
    await expect(range).toBeFocused();
    await expect(card).toContainText(identity);
    await expect(stage.getByRole('status')).toContainText(identity);
    const opened = page.waitForEvent('popup');
    await page.keyboard.press('Enter');
    const popup = await opened;
    const { repo, number } = pull;
    const path = repo.includes('/') ? repo : `erikunha/${repo}`;
    await expect(popup).toHaveURL(`https://github.com/${path}/pull/${number}`);
    await popup.close();
    await page.mouse.down();
    await page.mouse.up();
    await expect(range).not.toBeFocused();
    await expect(button(page, WORDS.openPull)).toBeVisible();
    await expect(card).toContainText(pointed);
  });

  test('losing WebGL mid-drag restores the heading and totals', async ({ page, isMobile }) => {
    test.skip(isMobile, 'this case holds a mouse button down');
    const stage = await openStill(page, VIEWPORTS.DESKTOP);
    await settledView(stage);
    const { x, y } = await freePoint(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(stage.locator('canvas')).toHaveCSS('cursor', 'grabbing');
    await page.mouse.move(x + DRAG_PX, y, { steps: DRAG_STEPS });
    const section = page.locator('#sec-github .github-city');
    await expect(section).toHaveAttribute('data-moving', '');
    await stage.locator('canvas').evaluate((node) => {
      const gl = (node as HTMLCanvasElement).getContext('webgl2');
      const extension = gl?.getExtension('WEBGL_lose_context');
      if (!extension) throw new Error('WebGL context loss is unavailable');
      extension.loseContext();
    });
    await expect(stage.locator('canvas')).toBeHidden({ timeout: DRAW_TIMEOUT_MS });
    await page.mouse.up();
    await expect(section.locator('[data-city-head]')).toHaveCSS('opacity', '1');
    await expect(section.locator('[data-city-copy]')).toHaveCSS('opacity', '1');
  });

  test('stops on the building the pointer rests on', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a touch device has no pointer to rest');
    const stage = await open(page);
    await waitForPicture(page, stage);
    await tipsHaveRun(page);
    await restOnBuilding(page, stage);
    const card = stage.locator('.city-canvas-box');
    await expect(card).toBeVisible();
    const held = await card.textContent();
    await waitForSameReading(
      async () => (await card.textContent()) ?? '',
      HELD_CARD_MS,
      HELD_CARD_MS * 2,
    );
    await expect(card).toHaveText(held ?? '');
  });
});
