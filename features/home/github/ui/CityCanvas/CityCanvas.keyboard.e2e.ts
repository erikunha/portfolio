import { layout } from '@/features/home/github/engine/layout';
import { type CityPull, readCity } from '@/features/home/github/model/city-record';
import {
  button,
  DRAW_TIMEOUT_MS,
  expectBackAt,
  expectMovedFrom,
  openStill,
  repoPlaces,
  screenOf,
  settledView,
  step,
  WORDS,
} from '@/tests/e2e/_helpers/city-view';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { tabKey } from '@/tests/e2e/_helpers/tab-key';
import { expect, type Locator, type Page, test } from '@/tests/e2e/_helpers/test';

const MAX_TABS = 140;
const WALKS_TO_EDGE = 8;
const CLOSE_UP_STEPS = 4;

async function tabTo(page: Page, target: Locator): Promise<void> {
  const tab = tabKey(page.context().browser()?.browserType().name() ?? '');
  const focused = target.and(page.locator(':focus'));
  for (let count = 0; count < MAX_TABS; count++) {
    await page.keyboard.press(tab);
    if (await focused.count()) break;
  }
  await expect(target).toBeFocused();
}

async function reachPicture(page: Page, isMobile: boolean) {
  const stage = await openStill(page, screenOf(isMobile));
  await tabTo(page, stage.getByRole('application', { name: WORDS.city }));
  await scrollToCenter(stage);
  return stage;
}

async function expectChosen(stage: Locator, range: Locator, pull: CityPull): Promise<void> {
  const identity = `${pull.repo} #${pull.number} `;
  await expect(range).toHaveAttribute('aria-valuetext', new RegExp(`^#${pull.number} `));
  await expect(stage.getByRole('status')).toContainText(identity);
  await expect(stage.locator('.city-canvas-box')).toBeVisible();
  await expect(stage.locator('.city-canvas-box')).toContainText(identity);
  await expect
    .poll(
      () =>
        stage.locator('.city-canvas-line').evaluate((line) => {
          const { m41: x, m42: y } = new DOMMatrixReadOnly(getComputedStyle(line).transform);
          const layer = line.parentElement;
          return Boolean(
            layer && x > 0 && x < layer.clientWidth && y > 0 && y < layer.clientHeight,
          );
        }),
      { timeout: DRAW_TIMEOUT_MS, message: 'The selected roof is inside the picture' },
    )
    .toBe(true);
}

test.describe('city keyboard navigation', () => {
  test.slow();

  test('brings a distant pull request into view and announces the next choice', async ({
    page,
    isMobile,
  }) => {
    const [response, stage] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname.startsWith('/api/city/')),
      reachPicture(page, isMobile),
    ]);
    const [first, next] = layout(readCity(await response.json()).pulls, isMobile).all;
    if (!first || !next) throw new Error('The city needs two pull requests');
    expect([next.pull.repo, next.pull.number]).not.toEqual([first.pull.repo, first.pull.number]);
    for (let walk = 0; walk < WALKS_TO_EDGE; walk++) await page.keyboard.press('Shift+ArrowRight');
    for (let zoom = 0; zoom < CLOSE_UP_STEPS; zoom++) await page.keyboard.press('=');
    await expect(button(page, WORDS.home)).toBeVisible();
    const distant = await settledView(stage);

    const range = step(page);
    await tabTo(page, range);
    await expectChosen(stage, range, first.pull);
    await expectMovedFrom(page, stage, distant);

    await expect(range).toBeFocused();
    const latest = Number(await range.inputValue());
    await page.keyboard.press('ArrowLeft');
    await expect(range).toHaveValue(String(latest - 1));
    await expectChosen(stage, range, next.pull);
  });

  test('turns, walks and zooms on the picture and returns with Home', async ({
    page,
    isMobile,
  }) => {
    const stage = await reachPicture(page, isMobile);
    const opening = await settledView(stage);
    const places = await repoPlaces(stage);
    const views = new Set<string>();
    const moves = ['ArrowRight', 'Shift+ArrowRight', '=', '-'];
    for (const key of moves) {
      await expect(stage.getByRole('application')).toBeFocused();
      await page.keyboard.press(key);
      await expect(button(page, WORDS.home)).toBeVisible();
      await expectMovedFrom(page, stage, opening);
      views.add(await settledView(stage));
      await page.keyboard.press('Home');
      await expect(button(page, WORDS.home)).toBeHidden();
      await expectBackAt(stage, places);
    }
    expect(views.size).toBe(moves.length);
  });
});
