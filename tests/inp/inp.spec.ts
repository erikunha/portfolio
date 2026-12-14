import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CDPSession, Locator, Page } from '@playwright/test';
import { openContactFromMenu } from '../e2e/_helpers/contact-journey';
import { VIEWPORTS, WIDTH } from '../e2e/_helpers/geometry';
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
  groupInteractions,
  INP_GOOD_MS,
  INP_PERCENTILE,
  inp,
} from './interaction-timing';

// A lab INP guard. Lighthouse in navigation mode loads the page and never touches it, so its INP
// audit has nothing to measure and is off in both configs. This spec drives the controls a
// visitor uses with real input events (CDP touch, key and mouse input, the same path a device
// takes) on the production build, observes Event Timing the way the web-vitals library does,
// groups the events into interactions and holds the 98th percentile of each control under the
// web-vitals "good" threshold. The CPU is slowed by the multiplier the mobile Lighthouse profile
// uses, read from the config so the two cannot drift apart.

const MOBILE_LIGHTHOUSE = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', '..', 'lighthouserc.mobile.json'), 'utf8'),
) as { ci: { collect: { settings: { throttling: { cpuSlowdownMultiplier: number } } } } };
const CPU_RATE = MOBILE_LIGHTHOUSE.ci.collect.settings.throttling.cpuSlowdownMultiplier;
// The mobile Lighthouse form factor (Moto G Power): 412 by 823 CSS px at 1.75 device pixels.
const PHONE = { width: WIDTH.PHONE_ANDROID_LARGE, height: 823 } as const;
const PHONE_SCALE = 1.75;
const DESKTOP = VIEWPORTS.DESKTOP;
const BUSY_HANDLER_MS = 300;
// Fifty paced interactions at a person's cadence on a throttled CPU take most of a minute.
const SCENARIO_TIMEOUT_MS = 180_000;

// web-vitals reports the 98th percentile once a page has 50 interactions. Each scenario makes at
// least that many, so the gate judges a real percentile and one stray frame cannot fail it alone.
const INTERACTIONS = 50;
// A person types about one key every 120ms and taps about every 250ms. Faster would queue
// events behind each other and measure the harness, not the control.
const KEY_DELAY_MS = 120;
const TAP_GAP_MS = 250;
const IDLE_TIMEOUT_MS = 3_000;
const TYPED = 'a measured line of typing for the field. ';

const SHELL_INPUT = SHELL_SELECTOR.input;
const DRAWER = '#section-drawer';
const DRAWER_MOTION_TOGGLE = `${DRAWER} [data-motion-toggle]`;
const TOPBAR_MOTION_TOGGLE = 'button[data-motion]';
const MIXER_KNOB = '#sec-guitar .guitar-mixer .knob-container:visible';
const MENU_TRIGGER_NAME = /^(Open menu|Abrir menu)$/;

type InpWindow = Window & {
  __inpRecords: EventRecord[];
  __inpObserver: PerformanceObserver;
};

type Measurement = { interactions: ReturnType<typeof groupInteractions>; inp: number };

async function throttle(page: Page, rate: number): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return cdp;
}

async function observeInteractions(page: Page): Promise<void> {
  await page.addInitScript((threshold) => {
    const scoped = window as unknown as InpWindow;
    scoped.__inpRecords = [];
    const keep = (entries: PerformanceEntryList) => {
      for (const entry of entries) {
        const timing = entry as PerformanceEventTiming;
        scoped.__inpRecords.push({
          interactionId: timing.interactionId,
          name: timing.name,
          duration: timing.duration,
          startTime: timing.startTime,
        });
      }
    };
    scoped.__inpObserver = new PerformanceObserver((list) => keep(list.getEntries()));
    scoped.__inpObserver.observe({
      type: 'event',
      buffered: true,
      durationThreshold: threshold,
    } as PerformanceObserverInit & { durationThreshold: number });
    window.addEventListener('pagehide', () => keep(scoped.__inpObserver.takeRecords()));
  }, EVENT_TIMING_THRESHOLD_MS);
}

async function settleIdle(page: Page): Promise<void> {
  await page.evaluate(
    (timeout) =>
      new Promise<void>((resolve) => {
        requestIdleCallback(() => requestAnimationFrame(() => resolve()), { timeout });
      }),
    IDLE_TIMEOUT_MS,
  );
}

async function startMeasuring(page: Page): Promise<void> {
  await settleIdle(page);
  await page.evaluate(() => {
    const scoped = window as unknown as InpWindow;
    scoped.__inpObserver.takeRecords();
    scoped.__inpRecords.length = 0;
  });
}

// Event Timing entries arrive after the frame that follows the event is presented, so the read
// waits two frames and one task before it empties the observer's queue.
async function stopMeasuring(page: Page): Promise<Measurement> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => resolve(), 200))),
      ),
  );
  const records = await page.evaluate(() => {
    const scoped = window as unknown as InpWindow;
    const late = scoped.__inpObserver.takeRecords();
    return [
      ...scoped.__inpRecords,
      ...late.map((entry) => {
        const timing = entry as PerformanceEventTiming;
        return {
          interactionId: timing.interactionId,
          name: timing.name,
          duration: timing.duration,
          startTime: timing.startTime,
        };
      }),
    ];
  });
  const interactions = groupInteractions(records);
  return { interactions, inp: inp(interactions) };
}

async function report(
  scenario: string,
  profile: string,
  measured: Measurement,
  testInfo: { annotations: { type: string; description?: string }[] },
): Promise<void> {
  const durations = measured.interactions.map((interaction) => interaction.duration);
  const summary = {
    scenario,
    profile,
    cpuRate: CPU_RATE,
    interactions: durations.length,
    p98: measured.inp,
    max: Math.max(0, ...durations),
    durations,
  };
  testInfo.annotations.push({ type: 'inp', description: JSON.stringify(summary) });
  console.log(`INP-LAB ${JSON.stringify(summary)}`);
}

function expectUnderBudget(scenario: string, measured: Measurement, minimum: number): void {
  const durations = measured.interactions.map((interaction) => interaction.duration);
  expect(
    durations.length,
    `${scenario}: the observer reported ${durations.length} interactions, so the meter saw too little to judge. A control that answers in under ${EVENT_TIMING_THRESHOLD_MS}ms is not reported, and a page that reports none was not measured at all.`,
  ).toBeGreaterThanOrEqual(minimum);
  expect(
    measured.inp,
    `${scenario}: the ${INP_PERCENTILE * 100}th percentile interaction took ${measured.inp}ms at ${CPU_RATE}x CPU, over the ${INP_GOOD_MS}ms web-vitals good threshold. Slowest interactions: ${[
      ...durations,
    ]
      .sort((a, b) => b - a)
      .slice(0, 5)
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

// waitForHydration takes a selector string, and a visible-only match needs a locator.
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
    await expect(input).toHaveValue(TYPED.repeat(2).slice(0, INTERACTIONS));
    await page.keyboard.press('Enter');
    await expect(page.locator(SHELL_SELECTOR.output).first()).toBeVisible();

    const measured = await stopMeasuring(page);
    await report('shell input', 'phone', measured, testInfo);
    expectUnderBudget('shell input', measured, 10);
  });

  test('section menu: opening and closing the drawer', async ({ page }, testInfo) => {
    await openPage(page);
    const trigger = await visibleMenuTrigger(page);
    await startMeasuring(page);

    const cycles = INTERACTIONS / 2;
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
    expectUnderBudget('section menu', measured, 10);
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
    expectUnderBudget('motion toggle (drawer)', measured, 10);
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
    await expect(message).toHaveValue(TYPED.repeat(2).slice(0, perField));

    const measured = await stopMeasuring(page);
    await report('contact form', 'phone', measured, testInfo);
    expectUnderBudget('contact form', measured, 10);
  });

  // The negative control that lives in the suite: the meter has to be able to fail. A handler
  // that holds the main thread for 300ms must read as over the threshold, or the guard would pass
  // on an observer that sees nothing.
  test('a 300ms busy handler on a real control reads over the threshold', async ({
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

    const measured = await stopMeasuring(page);
    await report('negative control', 'phone', measured, testInfo);
    expect(measured.interactions.length).toBeGreaterThan(0);
    expect(
      measured.inp,
      'the lab meter did not see a 300ms handler: the INP guard could pass while blind',
    ).toBeGreaterThanOrEqual(BUSY_HANDLER_MS);
    expect(measured.inp).toBeGreaterThanOrEqual(INP_GOOD_MS);
  });
});

test.describe('lab INP on the desktop profile', () => {
  test.describe.configure({ timeout: SCENARIO_TIMEOUT_MS });
  test.use({ viewport: DESKTOP, deviceScaleFactor: 1 });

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
    expectUnderBudget('motion toggle (top bar)', measured, 10);
  });

  test('mixer knob: dragging and stepping with the keyboard', async ({ page }, testInfo) => {
    await openPage(page);
    const knob = page.locator(MIXER_KNOB).first();
    await knob.scrollIntoViewIfNeeded();
    await waitForCommitted(page, knob);
    await startMeasuring(page);

    const box = await knob.boundingBox();
    if (box === null) throw new Error('the mixer knob has no box');
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const before = await knob.getAttribute('aria-valuenow');
    const drags = 10;
    for (let drag = 0; drag < drags; drag += 1) {
      await page.mouse.move(centre.x, centre.y);
      await page.mouse.down();
      await page.mouse.move(centre.x, centre.y + (drag % 2 === 0 ? -40 : 40), { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(TAP_GAP_MS);
    }
    await knob.focus();
    for (let step = 0; step < INTERACTIONS - drags; step += 1) {
      await page.keyboard.press(step % 2 === 0 ? 'ArrowUp' : 'ArrowDown');
      await page.waitForTimeout(KEY_DELAY_MS);
    }
    await page.keyboard.press('ArrowUp');
    expect(await knob.getAttribute('aria-valuenow'), 'the knob must have moved').not.toBe(before);

    const measured = await stopMeasuring(page);
    await report('mixer knob', 'desktop', measured, testInfo);
    expectUnderBudget('mixer knob', measured, 10);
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
    expectUnderBudget('shell input', measured, 10);
  });
});
