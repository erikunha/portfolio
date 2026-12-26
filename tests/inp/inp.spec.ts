import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CDPSession, Locator, Page } from '@playwright/test';
import { openContactFromMenu } from '../e2e/_helpers/contact-journey';
import { FRAME_DEADLINE_MS, settleFrames, VIEWPORTS, WIDTH } from '../e2e/_helpers/geometry';
import {
  COMMITTED_CONSTANTS,
  isCommittedToReact,
  waitForHydration,
} from '../e2e/_helpers/hydration';
import { installMockBackend } from '../e2e/_helpers/mock-backend';
import { SHELL_SELECTOR } from '../e2e/_helpers/shell';
import { gotoSettled } from '../e2e/_helpers/streamed';
import { expect, test } from '../e2e/_helpers/test';
import {
  EVENT_TIMING_THRESHOLD_MS,
  type EventRecord,
  INP_GOOD_MS,
  INP_PERCENTILE,
  type InteractionMeasurement,
  type InteractionSnapshot,
  measureInteractionWindow,
  READING_KIND,
} from './interaction-timing';

const MOBILE_LIGHTHOUSE = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', '..', 'lighthouserc.mobile.json'), 'utf8'),
) as { ci: { collect: { settings: { throttling: { cpuSlowdownMultiplier: number } } } } };
const CPU_RATE = MOBILE_LIGHTHOUSE.ci.collect.settings.throttling.cpuSlowdownMultiplier;
const PHONE_HEIGHT = 823;
const PHONE = { width: WIDTH.PHONE_ANDROID_LARGE, height: PHONE_HEIGHT } as const;
const PHONE_SCALE = 1.75;
const DESKTOP_SCALE = 1;
const DESKTOP = VIEWPORTS.DESKTOP;
const BUSY_HANDLER_MS = 300;
const SCENARIO_TIMEOUT_MS = 180_000;

const INTERACTIONS = 50;
const KEY_DELAY_MS = 120;
const TAP_GAP_MS = 250;
const IDLE_TIMEOUT_MS = 3_000;
const PRESENT_SETTLE_MS = 200;
const MIN_INTERACTIONS = 10;
const METER_ENTRY_TYPE = 'event';
const NEGATIVE_CONTROL_INTERACTIONS = 1;
const TYPED_REPEATS = 2;
const DRAG_COUNT = 10;
const DRAG_DISTANCE_PX = 40;
const DRAG_STEPS = 8;
const PERCENT = 100;
const SLOWEST_SHOWN = 5;
const HALF = 2;
const ALTERNATE = 2;
const TYPED = 'a measured line of typing for the field. ';

const SHELL_INPUT = SHELL_SELECTOR.input;
const DRAWER = '#section-drawer';
const DRAWER_MOTION_TOGGLE = `${DRAWER} [data-motion-toggle]`;
const TOPBAR_MOTION_TOGGLE = 'button[data-motion]';
const MIXER_KNOB = '#sec-guitar .guitar-mixer .knob-container:visible';
const MENU_TRIGGER_NAME = /^(Open menu|Abrir menu)$/;

type TimingCapture = {
  start: InteractionSnapshot | null;
  end: InteractionSnapshot | null;
  records: EventRecord[];
  droppedEntries: number;
};

type InpWindow = Window & {
  __inpMeter?: { start: () => void; stop: (settleMs: number) => Promise<TimingCapture> };
};

async function throttle(page: Page, rate: number): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return cdp;
}

async function observeInteractions(page: Page): Promise<void> {
  await page.addInitScript(
    ({ threshold, type, frameDeadlineMs }) => {
      if (!globalThis.PerformanceObserver?.supportedEntryTypes.includes(type)) return;

      const scoped = window as InpWindow;
      const snapshot = (): InteractionSnapshot => ({
        count: performance.interactionCount,
        timeOrigin: performance.timeOrigin,
        time: performance.now(),
      });
      const records: EventRecord[] = [];
      let start: InteractionSnapshot | null = null;
      let droppedEntries = 0;

      const keep = (entries: PerformanceEntryList) => {
        for (const entry of entries) {
          const timing = entry as PerformanceEventTiming;
          records.push({
            interactionId: timing.interactionId,
            name: timing.name,
            duration: timing.duration,
            startTime: timing.startTime,
          });
        }
      };
      const observer = new PerformanceObserver(
        (list, _observer, options?: { droppedEntriesCount?: number }) => {
          droppedEntries += options?.droppedEntriesCount ?? 0;
          keep(list.getEntries());
        },
      );
      observer.observe({ type, durationThreshold: threshold } as PerformanceObserverInit & {
        durationThreshold: number;
      });

      scoped.__inpMeter = {
        start: () => {
          observer.takeRecords();
          records.length = 0;
          droppedEntries = 0;
          start = snapshot();
        },
        stop: async (settleMs) => {
          const end = snapshot();
          await new Promise<void>((resolve, reject) => {
            const deadline = setTimeout(() => {
              reject(
                new Error(
                  `the presentation frames before the meter stops did not arrive within ${frameDeadlineMs}ms`,
                ),
              );
            }, frameDeadlineMs);
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                clearTimeout(deadline);
                setTimeout(resolve, settleMs);
              }),
            );
          });
          keep(observer.takeRecords());
          observer.disconnect();
          return {
            start,
            end: end.count === performance.interactionCount ? end : null,
            records,
            droppedEntries,
          };
        },
      };
    },
    {
      threshold: EVENT_TIMING_THRESHOLD_MS,
      type: METER_ENTRY_TYPE,
      frameDeadlineMs: FRAME_DEADLINE_MS,
    },
  );
}

async function settleIdle(page: Page): Promise<void> {
  await page.evaluate(
    (timeout) =>
      new Promise<void>((resolve) => {
        requestIdleCallback(() => resolve(), { timeout });
      }),
    IDLE_TIMEOUT_MS,
  );
  await settleFrames(page, 1, 'the frame after the page went idle');
}

async function startMeasuring(page: Page): Promise<void> {
  await settleIdle(page);
  await page.evaluate(() => {
    const meter = (window as InpWindow).__inpMeter;
    if (meter === undefined) throw new Error('the browser does not support Event Timing');
    meter.start();
  });
}

async function stopMeasuring(
  page: Page,
  minimum = MIN_INTERACTIONS,
): Promise<InteractionMeasurement> {
  await settleIdle(page);
  const capture = await page.evaluate(
    (settleMs) => (window as InpWindow).__inpMeter?.stop(settleMs) ?? null,
    PRESENT_SETTLE_MS,
  );
  return measureInteractionWindow(
    capture?.records ?? [],
    capture?.start ?? null,
    capture?.end ?? null,
    minimum,
    capture?.droppedEntries,
  );
}

async function report(
  scenario: string,
  profile: string,
  measured: InteractionMeasurement,
  testInfo: { annotations: { type: string; description?: string }[] },
): Promise<void> {
  const { nativeCount, interactions, reading } = measured;
  const durations = interactions.map((interaction) => interaction.duration);
  const summary = {
    scenario,
    profile,
    cpuRate: CPU_RATE,
    nativeInteractions: nativeCount,
    observedInteractions: interactions.length,
    p98: reading.kind === READING_KIND.observed ? reading.milliseconds : null,
    p98UpperBound: reading.kind === READING_KIND.upperBound ? reading.milliseconds : null,
    observedMax: durations.length === 0 ? null : Math.max(...durations),
    invalidReason: reading.kind === READING_KIND.invalid ? reading.reason : null,
    durations,
  };
  testInfo.annotations.push({ type: 'inp', description: JSON.stringify(summary) });
  console.log(`INP-LAB ${JSON.stringify(summary)}`);
}

function expectUnderBudget(scenario: string, measured: InteractionMeasurement): void {
  const { interactions, reading } = measured;
  if (reading.kind === READING_KIND.invalid) throw new Error(`${scenario}: ${reading.reason}`);

  const score =
    reading.kind === READING_KIND.upperBound
      ? `at most ${reading.milliseconds}`
      : `${reading.milliseconds}`;
  expect(
    reading.milliseconds,
    `${scenario}: the ${INP_PERCENTILE * PERCENT}th percentile interaction took ${score}ms at ${CPU_RATE}x CPU, over the ${INP_GOOD_MS}ms web-vitals good threshold. Slowest interactions: ${interactions
      .map((interaction) => interaction.duration)
      .sort((a, b) => b - a)
      .slice(0, SLOWEST_SHOWN)
      .join(', ')}ms.`,
  ).toBeLessThan(INP_GOOD_MS);
}

async function openPage(page: Page, path = '/'): Promise<CDPSession> {
  await installMockBackend(page, { ask: 'happy', log: 'accept', forget: 'happy' });
  await observeInteractions(page);
  const cdp = await throttle(page, CPU_RATE);
  await gotoSettled(page, path);
  return cdp;
}

async function visibleMenuTrigger(page: Page): Promise<Locator> {
  const trigger = page
    .getByRole('button', { name: MENU_TRIGGER_NAME })
    .filter({ visible: true })
    .first();
  await waitForCommitted(page, trigger);
  return trigger;
}

async function waitForCommitted(page: Page, target: Locator): Promise<void> {
  const node = await target.elementHandle();
  await page.waitForFunction(isCommittedToReact as (args: unknown) => boolean, [
    node,
    ...COMMITTED_CONSTANTS,
  ]);
  await settleIdle(page);
}

async function typeInto(page: Page, field: Locator, count: number): Promise<void> {
  await field.tap();
  const text = TYPED.repeat(Math.ceil(count / TYPED.length)).slice(0, count);
  await page.keyboard.type(text, { delay: KEY_DELAY_MS });
}

test.describe('lab INP on the phone profile', () => {
  test.describe.configure({ timeout: SCENARIO_TIMEOUT_MS });
  test.use({
    viewport: PHONE,
    deviceScaleFactor: PHONE_SCALE,
    isMobile: true,
    hasTouch: true,
  });

  test('shell input: typing and submitting a line', async ({ page }, testInfo) => {
    await openPage(page);
    await page.locator(SHELL_SELECTOR.form).scrollIntoViewIfNeeded();
    await waitForHydration(page, SHELL_SELECTOR.form);
    await startMeasuring(page);

    const input = page.locator(SHELL_INPUT);
    await typeInto(page, input, INTERACTIONS);
    await expect(input).toHaveValue(TYPED.repeat(TYPED_REPEATS).slice(0, INTERACTIONS));
    await page.keyboard.press('Enter');
    await expect(page.locator(SHELL_SELECTOR.output).first()).toBeVisible();

    const measured = await stopMeasuring(page);
    await report('shell input', 'phone', measured, testInfo);
    expectUnderBudget('shell input', measured);
  });

  test('section menu: opening and closing the drawer', async ({ page }, testInfo) => {
    await openPage(page);
    const trigger = await visibleMenuTrigger(page);
    await startMeasuring(page);

    const cycles = INTERACTIONS / HALF;
    for (let cycle = 0; cycle < cycles; cycle += 1) {
      await trigger.tap();
      await expect(page.locator(DRAWER)).toBeVisible();
      await page.waitForTimeout(TAP_GAP_MS);
      await page.keyboard.press('Escape');
      await expect(page.locator(DRAWER)).toBeHidden();
      await page.waitForTimeout(TAP_GAP_MS);
    }

    const measured = await stopMeasuring(page);
    await report('section menu', 'phone', measured, testInfo);
    expectUnderBudget('section menu', measured);
  });

  test('MOTION toggle in the drawer', async ({ page }, testInfo) => {
    await openPage(page);
    const trigger = await visibleMenuTrigger(page);
    await trigger.tap();
    await expect(page.locator(DRAWER)).toBeVisible();
    const toggle = page.locator(DRAWER_MOTION_TOGGLE);
    await startMeasuring(page);

    const states = new Set<string | undefined>();
    for (let tap = 0; tap < INTERACTIONS; tap += 1) {
      await toggle.tap();
      states.add(await page.evaluate(() => document.body.dataset.motion));
      await page.waitForTimeout(TAP_GAP_MS);
    }
    expect(states.size, 'the toggle must flip body[data-motion] back and forth').toBeGreaterThan(1);

    const measured = await stopMeasuring(page);
    await report('motion toggle (drawer)', 'phone', measured, testInfo);
    expectUnderBudget('motion toggle (drawer)', measured);
  });

  test('contact form: typing into the fields', async ({ page }, testInfo) => {
    await openPage(page);
    const form = await openContactFromMenu(page);
    await waitForHydration(page, '[data-testid="contact-form"]');
    await startMeasuring(page);

    const message = form.getByLabel('$ message:');
    const fields = [form.getByLabel('$ name:'), form.getByLabel('$ email:'), message];
    const perField = Math.ceil(INTERACTIONS / fields.length);
    for (const field of fields) await typeInto(page, field, perField);
    await expect(message).toHaveValue(TYPED.repeat(TYPED_REPEATS).slice(0, perField));

    const measured = await stopMeasuring(page);
    await report('contact form', 'phone', measured, testInfo);
    expectUnderBudget('contact form', measured);
  });

  test('a 300ms busy handler on a real control is refused by the budget', async ({
    page,
  }, testInfo) => {
    await openPage(page);
    const trigger = await visibleMenuTrigger(page);
    await trigger.evaluate((node, busyMs) => {
      node.addEventListener('click', () => {
        const end = performance.now() + busyMs;
        while (performance.now() < end) Math.sqrt(end);
      });
    }, BUSY_HANDLER_MS);
    await startMeasuring(page);

    await trigger.tap();
    await expect(page.locator(DRAWER)).toBeVisible();

    const measured = await stopMeasuring(page, NEGATIVE_CONTROL_INTERACTIONS);
    await report('negative control', 'phone', measured, testInfo);
    const { reading } = measured;
    if (reading.kind !== READING_KIND.observed) {
      throw new Error(
        `the lab meter did not observe a 300ms handler, so the INP guard could pass while blind: ${JSON.stringify(reading)}`,
      );
    }
    expect(
      reading.milliseconds,
      'the lab meter did not see a 300ms handler: the INP guard could pass while blind',
    ).toBeGreaterThanOrEqual(BUSY_HANDLER_MS);
    expect(() => expectUnderBudget('negative control', measured)).toThrow(
      `over the ${INP_GOOD_MS}ms web-vitals good threshold`,
    );
  });
});

test.describe('lab INP on the desktop profile', () => {
  test.describe.configure({ timeout: SCENARIO_TIMEOUT_MS });
  test.use({ viewport: DESKTOP, deviceScaleFactor: DESKTOP_SCALE });

  test('MOTION toggle in the top bar', async ({ page }, testInfo) => {
    await openPage(page);
    const toggle = page.locator(TOPBAR_MOTION_TOGGLE);
    await waitForHydration(page, TOPBAR_MOTION_TOGGLE);
    await startMeasuring(page);

    const states = new Set<string | undefined>();
    for (let click = 0; click < INTERACTIONS; click += 1) {
      await toggle.click();
      states.add(await page.evaluate(() => document.body.dataset.motion));
      await page.waitForTimeout(TAP_GAP_MS);
    }
    expect(states.size, 'the toggle must flip body[data-motion] back and forth').toBeGreaterThan(1);

    const measured = await stopMeasuring(page);
    await report('motion toggle (top bar)', 'desktop', measured, testInfo);
    expectUnderBudget('motion toggle (top bar)', measured);
  });

  test('mixer knob: dragging and stepping with the keyboard', async ({ page }, testInfo) => {
    await openPage(page);
    const knob = page.locator(MIXER_KNOB).first();
    await knob.scrollIntoViewIfNeeded();
    await waitForCommitted(page, knob);
    await startMeasuring(page);

    const box = await knob.boundingBox();
    if (box === null) throw new Error('the mixer knob has no box');
    const centre = { x: box.x + box.width / HALF, y: box.y + box.height / HALF };
    const before = await knob.getAttribute('aria-valuenow');
    for (let drag = 0; drag < DRAG_COUNT; drag += 1) {
      await page.mouse.move(centre.x, centre.y);
      await page.mouse.down();
      await page.mouse.move(
        centre.x,
        centre.y + (drag % ALTERNATE === 0 ? -DRAG_DISTANCE_PX : DRAG_DISTANCE_PX),
        { steps: DRAG_STEPS },
      );
      await page.mouse.up();
      await page.waitForTimeout(TAP_GAP_MS);
    }
    await knob.focus();
    for (let step = 0; step < INTERACTIONS - DRAG_COUNT; step += 1) {
      await page.keyboard.press(step % ALTERNATE === 0 ? 'ArrowUp' : 'ArrowDown');
      await page.waitForTimeout(KEY_DELAY_MS);
    }
    await page.keyboard.press('ArrowUp');
    expect(await knob.getAttribute('aria-valuenow'), 'the knob must have moved').not.toBe(before);

    const measured = await stopMeasuring(page);
    await report('mixer knob', 'desktop', measured, testInfo);
    expectUnderBudget('mixer knob', measured);
  });

  test('shell input: typing and submitting a line', async ({ page }, testInfo) => {
    await openPage(page);
    await page.locator(SHELL_SELECTOR.form).scrollIntoViewIfNeeded();
    await waitForHydration(page, SHELL_SELECTOR.form);
    await startMeasuring(page);

    const input = page.locator(SHELL_INPUT);
    await input.click();
    await page.keyboard.type(TYPED.slice(0, INTERACTIONS), { delay: KEY_DELAY_MS });
    await page.keyboard.press('Enter');
    await expect(page.locator(SHELL_SELECTOR.output).first()).toBeVisible();

    const measured = await stopMeasuring(page);
    await report('shell input', 'desktop', measured, testInfo);
    expectUnderBudget('shell input', measured);
  });
});
