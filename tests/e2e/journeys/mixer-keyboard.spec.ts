import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { tabKey } from '@/tests/e2e/_helpers/tab-key';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const MIXER = '#sec-guitar .guitar-mixer';
const CONTROLS = `${MIXER} [role="slider"]:visible, ${MIXER} button:visible`;
const SLIDERS = `${MIXER} [role="slider"]:visible`;
const SKIP_LINK = `${MIXER} a.mixer-skip-link`;
const MIN_RING_PX = 2;
const NO_OUTLINE = 'none';
const VIEWPORT = { width: WIDTH.DESKTOP, height: 900 } as const;
const ARROW_STEPS = 3;

async function openMixer(page: Page): Promise<void> {
  await installMockBackend(page, { log: 'accept', forget: 'happy' });
  await freezeMotion(page);
  await page.setViewportSize(VIEWPORT);
  await page.goto('/');
  await scrollToCenter(page.locator(MIXER));
  await waitForHydration(page, `${MIXER} [role="slider"]`);
}

async function activeControl(page: Page) {
  return page.evaluate((mixerSelector) => {
    const node = document.activeElement;
    if (!node || node === document.body) return null;
    const style = getComputedStyle(node);
    return {
      label: node.getAttribute('aria-label') ?? node.textContent?.trim() ?? '',
      inMixer: document.querySelector(mixerSelector)?.contains(node) ?? false,
      ringStyle: style.outlineStyle,
      ringWidth: Number.parseFloat(style.outlineWidth) || 0,
    };
  }, MIXER);
}

test('Tab walks every mixer control in order, each shows a focus ring, and focus leaves', {
  tag: '@cross-browser',
}, async ({ page, browserName }) => {
  await openMixer(page);
  const controls = page.locator(CONTROLS);
  const count = await controls.count();
  expect(count, 'the mixer exposes faders, knobs and buttons').toBeGreaterThan(3);
  const expected = await controls.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute('aria-label') ?? node.textContent?.trim() ?? ''),
  );

  await controls.first().focus();
  const visited: string[] = [];
  for (let step = 0; step < count; step++) {
    const active = await activeControl(page);
    expect(active?.inMixer, `step ${step} is outside the mixer`).toBe(true);
    expect(
      active?.ringStyle,
      `${active?.label} has no outline when focused by keyboard (WCAG 2.4.7)`,
    ).not.toBe(NO_OUTLINE);
    expect(
      active?.ringWidth,
      `${active?.label} ring is thinner than ${MIN_RING_PX}px`,
    ).toBeGreaterThanOrEqual(MIN_RING_PX);
    visited.push(active?.label ?? '');
    await page.keyboard.press(tabKey(browserName));
  }

  expect(visited).toEqual(expected);
  const after = await activeControl(page);
  expect(after?.inMixer, 'Tab after the last control stays inside the mixer: a focus trap').toBe(
    false,
  );
});

test('Shift+Tab from the first control leaves the mixer backwards', {
  tag: '@cross-browser',
}, async ({ page, browserName }) => {
  await openMixer(page);
  await page.locator(CONTROLS).first().focus();

  await page.keyboard.press(tabKey(browserName, 'backward'));
  await expect(
    page.locator(SKIP_LINK),
    'the skip link is the stop before the controls',
  ).toBeFocused();
  await page.keyboard.press(tabKey(browserName, 'backward'));

  await expect.poll(async () => (await activeControl(page))?.inMixer).toBe(false);
});

test('arrow keys move every slider and the value text follows', { tag: '@cross-browser' }, async ({
  page,
}) => {
  await openMixer(page);
  const sliders = page.locator(SLIDERS);
  const count = await sliders.count();
  expect(count).toBeGreaterThan(0);

  for (let index = 0; index < count; index++) {
    const slider = sliders.nth(index);
    const name = await slider.getAttribute('aria-label');
    await slider.focus();
    await page.keyboard.press('Home');
    const floor = Number(await slider.getAttribute('aria-valuenow'));
    for (let step = 0; step < ARROW_STEPS; step++) await page.keyboard.press('ArrowRight');
    const raised = Number(await slider.getAttribute('aria-valuenow'));
    expect(raised, `${name}: ArrowRight did not raise the value`).toBeGreaterThan(floor);
    await page.keyboard.press('ArrowLeft');
    const lowered = Number(await slider.getAttribute('aria-valuenow'));
    expect(lowered, `${name}: ArrowLeft did not lower the value`).toBeLessThan(raised);
    await page.keyboard.press('End');
    const ceiling = Number(await slider.getAttribute('aria-valuenow'));
    expect(ceiling).toBeGreaterThan(lowered);
    expect(await slider.getAttribute('aria-valuetext')).not.toBe('');
    expect(await slider.getAttribute('aria-valuetext')).not.toBeNull();
  }
});
