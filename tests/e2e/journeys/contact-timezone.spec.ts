import type { Locator } from '@playwright/test';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { isExpectedConsoleError } from '@/tests/e2e/_helpers/console-errors';
import { scrollToClockPanel } from '@/tests/e2e/_helpers/contact-journey';
import {
  horizontalOverflow as pageOverflowOf,
  settleFrames,
  WIDTH,
} from '@/tests/e2e/_helpers/geometry';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const FIXED_NOW = new Date('2026-11-02T15:00:00Z');
const CHRISTMAS_NOON = new Date('2026-12-25T15:00:00Z');
const DAY_OFF_READINGS = [
  { path: '/', reading: 'OFF HOURS · back in ~70h, message anyway' },
  { path: '/pt', reading: 'FORA DO HORÁRIO · volta em ~70h, envie mesmo assim' },
] as const;
const VIEWPORTS = [
  { name: '320', width: WIDTH.PHONE_NARROW, height: 700 },
  { name: '390', width: WIDTH.PHONE, height: 844 },
  { name: '768', width: WIDTH.TABLET, height: 1024 },
  { name: '1280', width: WIDTH.DESKTOP, height: 720 },
] as const;
const PROPOSE_LABEL = 'PROPOSE_IN_MESSAGE ↙';
const SEARCH_LABEL = 'Cities';
const PHONE_FRAME_PX = 58;
const SUGGESTIONS = 6;
const MESSAGE_LABEL = '$ message:';
const FOCUS_LINK_LABEL = 'edit message ↑';
const PHONE = { width: WIDTH.PHONE, height: 844 };
const DESKTOP = { width: WIDTH.DESKTOP, height: 720 };
const CLOCK_PATTERN = /^\d{2}:\d{2}:\d{2}$/;
const TICK_TIMEOUT_MS = 5_000;
const ERROR_STATUS_FLOOR = 400;
const HTTP_NOT_FOUND = 404;
const ISLAND_READY_TIMEOUT_MS = 20_000;

test.use({ deviceScaleFactor: 1 });

type Findings = { consoleErrors: string[]; failedRequests: string[] };

function watch(page: Page): Findings {
  const findings: Findings = { consoleErrors: [], failedRequests: [] };
  page.on('console', (message) => {
    if (message.type() === 'error' && !isExpectedConsoleError(message.text(), page.url())) {
      findings.consoleErrors.push(message.text());
    }
  });
  page.on('pageerror', (error) => findings.consoleErrors.push(error.message));
  page.on('requestfailed', (request) =>
    findings.failedRequests.push(
      `${request.method()} ${request.url()} ${request.failure()?.errorText}`,
    ),
  );
  page.on('response', (response) => {
    if (response.status() >= ERROR_STATUS_FLOOR) {
      findings.failedRequests.push(`${response.status()} ${response.url()}`);
    }
  });
  return findings;
}

async function openPanel(page: Page, path = '/') {
  await page.goto(path);
  await scrollToClockPanel(page);
  const panel = page.getByTestId('contact-timezone');
  await expect(panel).toBeVisible({ timeout: ISLAND_READY_TIMEOUT_MS });
  await scrollToCenter(panel);
  return panel;
}

async function horizontalOverflow(page: Page) {
  const panelEdges = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const panel = document.querySelector('[data-testid="contact-timezone"]');
    const box = panel?.getBoundingClientRect();
    return { panelLeft: box?.left ?? 0, panelRight: (box?.right ?? 0) - viewport };
  });
  return { pageOverflow: await pageOverflowOf(page), ...panelEdges };
}

test.describe('contact timezone panel on a day off', { tag: '@cross-browser' }, () => {
  for (const { path, reading } of DAY_OFF_READINGS) {
    test(`reads off hours at noon on Christmas at ${path}`, async ({ page }) => {
      await page.clock.setFixedTime(CHRISTMAS_NOON);

      const panel = await openPanel(page, path);

      await expect(panel.getByTestId('ctz-status')).toContainText(reading);
      await expect(panel.getByTestId('ctz-status')).toHaveAttribute('data-online', 'false');
    });
  }
});

test.describe('contact timezone panel, visitor in Berlin', { tag: '@cross-browser' }, () => {
  test.use({ timezoneId: 'Europe/Berlin', locale: 'en-US' });

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_NOW);
  });

  test('states where the visitor is and shows both map labels', async ({ page }) => {
    const findings = watch(page);
    const panel = await openPanel(page);

    await expect(panel.getByTestId('ctz-youare')).toHaveText('Time zone: Europe/Berlin');
    await expect(panel.getByTestId('ctz-detected')).toHaveText('auto-detected');
    await expect(panel.getByRole('img', { name: /World map/ })).toBeVisible();
    await expect(panel.getByTestId('ctz-label-erik')).toBeVisible();
    await expect(panel.getByTestId('ctz-label-you')).toBeVisible();
    await expect(panel.getByTestId('ctz-label-you')).toContainText('UTC+1');
    await expect(panel.getByTestId('ctz-pin-erik')).toBeVisible();
    await expect(panel.getByTestId('ctz-pin-you')).toBeVisible();
    await expect(panel.getByTestId('ctz-route')).toHaveCount(1);

    await expect(panel.getByTestId('ctz-clock-erik')).toHaveText('12:00:00');
    await expect(panel.getByTestId('ctz-clock-you')).toHaveText('16:00:00');
    await expect(panel.getByTestId('ctz-status')).toHaveAttribute('data-online', 'true');
    await expect(panel.getByTestId('ctz-overlap')).toContainText('4 hours overlap');
    await expect(panel.getByTestId('ctz-overlap')).toContainText('14:00 to 18:00 your time');
    await expect(page.locator('.contact-reach .contact-fact').first()).toBeVisible();

    expect(findings.consoleErrors, 'the panel logs no console error').toEqual([]);
    expect(findings.failedRequests, 'the panel causes no failed request').toEqual([]);
  });

  test('searching a city and picking it with the keyboard moves the visitor pin', async ({
    page,
  }) => {
    const findings = watch(page);
    const panel = await openPanel(page);
    const combobox = panel.getByRole('combobox', { name: SEARCH_LABEL });

    await combobox.click();
    await combobox.pressSequentially('tokyo');
    await expect(combobox).toHaveAttribute('aria-expanded', 'true');
    const option = panel.getByRole('option', { name: /Tokyo Japan/ });
    await expect(option).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await expect(combobox).toHaveAttribute('aria-activedescendant', /.+/);
    await page.keyboard.press('Enter');

    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(combobox).toBeFocused();
    await expect(panel.getByTestId('ctz-youare')).toHaveText('Time zone: Asia/Tokyo');
    await expect(panel.getByTestId('ctz-detected')).toHaveText(/^Tokyo \/ Japan$/);
    await expect(panel.getByTestId('ctz-label-you')).toContainText('Tokyo');
    await expect(panel.getByTestId('ctz-label-you')).toContainText('00:00');
    await expect(panel.getByTestId('ctz-label-erik')).toBeVisible();
    await expect(panel.getByRole('img', { name: /you: Tokyo \/ Japan/ })).toBeVisible();

    expect(findings.consoleErrors).toEqual([]);
    expect(findings.failedRequests).toEqual([]);
  });

  test('the option chosen with the arrows stays in sight inside the list', async ({ page }) => {
    const panel = await openPanel(page);
    const combobox = panel.getByRole('combobox', { name: SEARCH_LABEL });
    await combobox.click();
    const options = panel.getByRole('option');
    await expect(options).toHaveCount(SUGGESTIONS);

    for (let step = 1; step < SUGGESTIONS; step++) await combobox.press('ArrowDown');

    const chosen = panel.getByRole('option', { selected: true });
    await expect(chosen).toHaveCount(1);
    await expect
      .poll(() =>
        chosen.evaluate((option) => {
          const list = option.parentElement?.getBoundingClientRect();
          const box = option.getBoundingClientRect();
          return list ? box.top >= list.top - 1 && box.bottom <= list.bottom + 1 : false;
        }),
      )
      .toBe(true);
  });

  test('at 390 the panel uses the screen and keeps the list beside the preview', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    const panel = await openPanel(page);
    const combobox = panel.getByRole('combobox', { name: SEARCH_LABEL });
    const content = await panel.boundingBox();
    const usable = await page.evaluate(() => document.body.getBoundingClientRect().width);
    expect(content?.width).toBe(usable - PHONE_FRAME_PX);

    await combobox.click();
    await combobox.pressSequentially('porto');
    const list = await panel.getByRole('listbox').boundingBox();
    const preview = await panel.getByRole('button', { name: /^use/ }).boundingBox();
    expect(preview?.x).toBeGreaterThanOrEqual((list?.x ?? 0) + (list?.width ?? 0));
    await expect(panel.getByTestId('ctz-youare')).toHaveText(/^Preview: Europe\/Lisbon$/);
  });

  for (const width of [WIDTH.PHONE, WIDTH.DESKTOP]) {
    test(`the search field stays in place while a city is previewed at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: PHONE.height });
      const panel = await openPanel(page);
      const combobox = panel.getByRole('combobox', { name: SEARCH_LABEL });
      const offset = async () =>
        ((await combobox.boundingBox())?.y ?? 0) - ((await panel.boundingBox())?.y ?? 0);
      const before = await offset();

      for (const city of ['new york', 'santo domingo', 'buenos aires']) {
        await combobox.click();
        await combobox.pressSequentially(city);
        await expect(panel.getByTestId('ctz-youare')).toHaveText(/^Preview: America/);
        expect(Math.abs((await offset()) - before), `${city} previewed`).toBeLessThan(1);

        await combobox.press('Enter');
        await expect(panel.getByTestId('ctz-youare')).toHaveText(/^Time zone: America/);
        expect(Math.abs((await offset()) - before), `${city} chosen`).toBeLessThan(1);
      }
    });
  }

  test('a click on propose while the list is open reaches the button', async ({ page }) => {
    const panel = await openPanel(page);
    const combobox = panel.getByRole('combobox', { name: SEARCH_LABEL });
    await combobox.click();
    await combobox.pressSequentially('new york');
    await expect(panel.getByRole('option').first()).toBeVisible();

    await panel.getByRole('button', { name: PROPOSE_LABEL }).click();

    await expect(page.getByLabel(MESSAGE_LABEL)).toHaveValue(/New York/);
    await expect(panel.getByTestId('ctz-proposed')).toBeVisible();
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.getByTestId('ctz-youare')).toHaveText('Time zone: America/New_York');
  });

  test('tab from a list that scrolls moves the focus to the propose button', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName === 'webkit', 'Safari leaves buttons out of the Tab order by default');
    const panel = await openPanel(page);
    const combobox = panel.getByRole('combobox', { name: SEARCH_LABEL });
    await combobox.click();
    await combobox.pressSequentially('san');
    const list = panel.getByRole('listbox');
    await expect(list).toBeVisible();
    expect(await list.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);

    await page.keyboard.press('Tab');

    await expect(panel.getByRole('button', { name: PROPOSE_LABEL })).toBeFocused();
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
  });

  test('a click on the count focuses the field and keeps the typed city', async ({ page }) => {
    const panel = await openPanel(page);
    const combobox = panel.getByRole('combobox', { name: SEARCH_LABEL });
    const pressCount = async () => {
      const box = await panel.getByTestId('ctz-count').boundingBox();
      if (!box) throw new Error('the count is not on screen');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };

    await pressCount();
    await expect(combobox).toBeFocused();

    await combobox.pressSequentially('porto');
    await expect(panel.getByRole('option').first()).toBeVisible();
    await pressCount();

    await expect(combobox).toHaveValue('porto');
    await expect(combobox).toBeFocused();
    await expect(combobox).toHaveAttribute('aria-expanded', 'true');
  });

  test('escape closes the list and keeps the typed search out of the choice', async ({ page }) => {
    const panel = await openPanel(page);
    const combobox = panel.getByRole('combobox', { name: SEARCH_LABEL });

    await combobox.click();
    await combobox.pressSequentially('lis');
    await expect(panel.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(combobox).toHaveAttribute('aria-expanded', 'false');
    await expect(panel.getByTestId('ctz-place')).toHaveText('Europe/Berlin');
  });

  test('propose appends the best slot to the contact message', async ({ page }) => {
    const findings = watch(page);
    const panel = await openPanel(page);
    const message = page.getByLabel(MESSAGE_LABEL);
    await expect(message).toBeVisible();
    await message.fill('Hello Erik, I would like to talk about a role.');

    await panel.getByRole('button', { name: PROPOSE_LABEL }).click();

    await expect(panel.getByTestId('ctz-proposed')).toBeVisible();
    await expect(message).toHaveValue(
      /Hello Erik, I would like to talk about a role\.\nWould a call at /,
    );
    await expect(message).toHaveValue(/\(UTC\+1\)/);
    await expect(message).toHaveValue(/for you in São Paulo\./);

    await panel.getByRole('button', { name: PROPOSE_LABEL }).click();
    const value = await message.inputValue();
    expect(
      value.match(/Would a call at/g),
      'proposing the same slot twice adds one line',
    ).toHaveLength(1);

    expect(findings.consoleErrors).toEqual([]);
    expect(findings.failedRequests).toEqual([]);
  });

  test('on a phone the added confirmation links back to the message field', async ({ page }) => {
    await page.setViewportSize(PHONE);
    const findings = watch(page);
    const panel = await openPanel(page);
    const message = page.getByLabel(MESSAGE_LABEL);

    await panel.getByRole('button', { name: PROPOSE_LABEL }).click();

    await expect(panel.getByTestId('ctz-proposed')).toBeVisible();
    const link = panel.getByRole('link', { name: FOCUS_LINK_LABEL });
    await expect(link).toBeVisible({ timeout: ISLAND_READY_TIMEOUT_MS });
    await expect(message).not.toBeFocused();
    await link.click();
    await expect(message).toBeFocused();
    await expect(message).toHaveValue(/Would a call at /);
    expect(page.url(), 'the link does not leave a hash behind').not.toContain('#');

    expect(findings.consoleErrors).toEqual([]);
    expect(findings.failedRequests).toEqual([]);
  });

  test('at 1280 the form sits beside the panel, so the confirmation shows no link', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const panel = await openPanel(page);

    await panel.getByRole('button', { name: PROPOSE_LABEL }).click();

    await expect(panel.getByTestId('ctz-proposed')).toBeVisible();
    await expect(panel.getByRole('link', { name: FOCUS_LINK_LABEL })).toBeHidden();
  });

  for (const viewport of [PHONE, DESKTOP]) {
    test(`both pins stay on the map at ${viewport.width}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const panel = await openPanel(page);
      const svg = await panel.getByRole('img', { name: /World map/ }).boundingBox();
      for (const pin of ['ctz-pin-erik', 'ctz-pin-you']) {
        const box = await panel.getByTestId(pin).boundingBox();
        expect(box, pin).not.toBeNull();
        expect(
          (box?.y ?? 0) + (box?.height ?? 0),
          `${pin} is above the map's bottom edge`,
        ).toBeLessThanOrEqual((svg?.y ?? 0) + (svg?.height ?? 0) + 1);
        expect(box?.y ?? 0, `${pin} is below the map's top edge`).toBeGreaterThanOrEqual(
          (svg?.y ?? 0) - 1,
        );
      }
    });
  }

  for (const viewport of VIEWPORTS) {
    test(`no horizontal overflow at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const panel = await openPanel(page);
      await expect(panel.getByTestId('ctz-label-erik')).toBeVisible();
      await expect(panel.getByTestId('ctz-label-you')).toBeVisible();

      const overflow = await horizontalOverflow(page);
      expect(
        overflow.pageOverflow,
        `the page does not scroll sideways at ${viewport.name}`,
      ).toEqual([]);
      expect(overflow.panelLeft, 'the panel starts inside the viewport').toBeGreaterThanOrEqual(0);
      expect(overflow.panelRight, 'the panel ends inside the viewport').toBeLessThanOrEqual(0);

      await panel.getByRole('combobox', { name: SEARCH_LABEL }).click();
      await panel.getByRole('combobox', { name: SEARCH_LABEL }).pressSequentially('a');
      await expect(panel.getByRole('option').first()).toBeVisible();
      const listed = await horizontalOverflow(page);
      expect(
        listed.pageOverflow,
        `the open list does not scroll sideways at ${viewport.name}`,
      ).toEqual([]);
    });
  }
});

test.describe('contact timezone panel, visitor in São Paulo', { tag: '@cross-browser' }, () => {
  test.use({ timezoneId: 'America/Sao_Paulo', locale: 'en-US' });

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_NOW);
  });

  test('keeps both pins and labels visible without a route when the visitor is near Erik', async ({
    page,
  }) => {
    const findings = watch(page);
    const panel = await openPanel(page);

    await expect(panel.getByTestId('ctz-youare')).toHaveText('Time zone: America/Sao_Paulo');
    await expect(panel.getByTestId('ctz-label-erik')).toBeVisible();
    await expect(panel.getByTestId('ctz-label-you')).toBeVisible();
    await expect(panel.getByTestId('ctz-pin-erik')).toBeVisible();
    await expect(panel.getByTestId('ctz-pin-you')).toBeVisible();
    await expect(panel.getByTestId('ctz-route')).toHaveCount(0);
    await expect(panel.getByTestId('ctz-clock-erik')).toHaveText('12:00:00');
    await expect(panel.getByTestId('ctz-clock-you')).toHaveText('12:00:00');

    const erik = await panel.getByTestId('ctz-label-erik').boundingBox();
    const you = await panel.getByTestId('ctz-label-you').boundingBox();
    expect(erik).not.toBeNull();
    expect(you).not.toBeNull();
    const separated =
      (erik?.x ?? 0) >= (you?.x ?? 0) + (you?.width ?? 0) ||
      (you?.x ?? 0) >= (erik?.x ?? 0) + (erik?.width ?? 0) ||
      (erik?.y ?? 0) >= (you?.y ?? 0) + (you?.height ?? 0) ||
      (you?.y ?? 0) >= (erik?.y ?? 0) + (erik?.height ?? 0);
    expect(separated, 'the two map labels do not overlap').toBe(true);

    expect(findings.consoleErrors).toEqual([]);
    expect(findings.failedRequests).toEqual([]);
  });

  test('picking another city replaces both the label and the place', async ({ page }) => {
    const panel = await openPanel(page);
    const combobox = panel.getByRole('combobox', { name: SEARCH_LABEL });

    await combobox.click();
    await combobox.pressSequentially('berlin');
    await panel
      .getByRole('option', { name: /Munich/ })
      .or(panel.getByRole('option', { name: /Berlin Germany/ }))
      .first()
      .click();

    await expect(panel.getByTestId('ctz-youare')).toHaveText('Time zone: Europe/Berlin');
    await expect(panel.getByTestId('ctz-detected')).toHaveText(/^(Berlin|Munich) \/ Germany$/);
    await expect(panel.getByTestId('ctz-label-you')).toContainText('16:00');
    await expect(panel.getByTestId('ctz-route')).toHaveCount(1);
  });
});

test.describe('contact timezone panel, visitor in a zone with a long name', {
  tag: '@cross-browser',
}, () => {
  test.use({ timezoneId: 'America/Argentina/Rio_Gallegos', locale: 'en-US' });

  for (const path of ['/', '/pt']) {
    for (const width of [WIDTH.PHONE_NARROW, WIDTH.PHONE, WIDTH.LAPTOP, WIDTH.DESKTOP]) {
      test(`shows the whole zone name on ${path} at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: PHONE.height });
        const panel = await openPanel(page, path);
        const zone = panel.getByTestId('ctz-place');
        await expect(zone).toHaveText('America/…/Rio_Gallegos');

        const cut = await panel
          .getByTestId('ctz-youare')
          .evaluate((line) => line.scrollWidth - line.clientWidth);
        expect(cut).toBeLessThanOrEqual(0);
      });
    }
  }
});

test.describe('contact timezone panel in Portuguese, visitor in Berlin', {
  tag: '@cross-browser',
}, () => {
  test.use({ timezoneId: 'Europe/Berlin', locale: 'pt-BR' });

  test('names places in Portuguese and finds them by either language', async ({ page }) => {
    await page.clock.setFixedTime(FIXED_NOW);
    const panel = await openPanel(page, '/pt');
    const search = panel.getByRole('combobox');

    await expect(panel.getByTestId('ctz-youare')).toHaveText('Seu fuso: Europe/Berlin');
    await expect(panel.getByRole('img')).toHaveAccessibleName(/você: UTC\+1,/);

    for (const query of ['japao', 'japan', 'toquio']) {
      await search.fill(query);
      await expect(panel.getByRole('option').first()).toContainText(/Tóquio\s*Japão/);
    }
    await search.press('Enter');

    await expect(panel.getByTestId('ctz-youare')).toHaveText('Seu fuso: Asia/Tokyo');
    await expect(panel.getByTestId('ctz-detected')).toHaveText(/^Tóquio \/ Japão$/);
    await expect(panel.getByTestId('ctz-announce')).toContainText('Fuso definido: Tóquio / Japão.');
    await expect(page.getByPlaceholder('voce@empresa.com')).toBeAttached();
  });
});

test.describe('contact timezone city list on a bad network', { tag: '@cross-browser' }, () => {
  test.use({ timezoneId: 'Europe/Berlin', locale: 'en-US' });

  test('says the list did not load and loads it on the next try without moving', async ({
    page,
  }) => {
    let answers = false;
    await page.route('**/cities/en', (route) =>
      answers ? route.continue() : route.fulfill({ status: 500, body: '' }),
    );
    const panel = await openPanel(page);
    const retry = panel.getByRole('button', { name: '[ RETRY ]' });
    await expect(panel.getByTestId('ctz-youare')).toContainText('The city list did not load.');
    await expect(panel.getByTestId('ctz-clock-you')).toBeVisible();
    const before = await panel.boundingBox();

    const reachable = await retry.evaluate((button) => {
      const { left, top, width, height } = button.getBoundingClientRect();
      const x = left + width / 2;
      const y = top + height / 2;
      return [-21, 21].every((offset) => document.elementFromPoint(x, y + offset) === button);
    });
    expect(reachable, 'a 44 px target around the retry button').toBe(true);

    answers = true;
    await retry.click();
    await expect(panel.getByRole('combobox')).toBeFocused();

    await expect(panel.getByTestId('ctz-youare')).toHaveText('Time zone: Europe/Berlin');
    const after = await panel.boundingBox();
    expect(after?.height).toBe(before?.height);
  });

  test('says it is loading once the answer takes long', async ({ page }) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/cities/en', async (route) => {
      await held;
      await route.continue();
    });
    const panel = await openPanel(page);

    await panel.getByRole('combobox', { name: SEARCH_LABEL }).click();
    await expect(panel.locator('.ctz-note')).toHaveText('Loading cities…');
    release();

    await expect(panel.getByRole('option').first()).toBeVisible();
  });
});

test.describe('contact timezone panel on a narrow screen', { tag: '@cross-browser' }, () => {
  test.use({ timezoneId: 'Europe/Berlin' });

  for (const path of ['/', '/pt']) {
    test(`cuts nothing with text at 200% at ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: WIDTH.PHONE_NARROW, height: PHONE.height });
      await page.clock.setFixedTime(FIXED_NOW);
      const panel = await openPanel(page, path);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      await settleFrames(page);

      const cut = await panel.evaluate((root) => {
        const edge = Math.min(
          root.getBoundingClientRect().right,
          document.documentElement.clientWidth,
        );
        const parts =
          '.ctz-status, .ctz-clock, .ctz-location, .ctz-rows, .ctz-cells, .ctz-axis span, .ctz-slot, .ctz-slot-body, .ctz-propose, .ctz-overlap, .ctz-overlap-hours';
        return [...root.querySelectorAll(parts)]
          .filter(
            (part) =>
              part.getBoundingClientRect().right > edge + 1 ||
              (part.clientWidth > 0 && part.scrollWidth > part.clientWidth + 1),
          )
          .map((part) => `${part.className || part.textContent}`);
      });

      expect(cut, 'parts that run past the panel').toEqual([]);
    });

    test(`keeps the slot dot on the line of the time after it at ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: WIDTH.PHONE_NARROW, height: PHONE.height });
      await page.clock.setFixedTime(FIXED_NOW);
      const panel = await openPanel(page, path);

      const apart = await panel.getByTestId('ctz-slot-erik').evaluate((time) => {
        const range = document.createRange();
        for (const node of time.parentElement?.childNodes ?? []) {
          const at = node.textContent?.indexOf('·') ?? -1;
          if (node.nodeType !== Node.TEXT_NODE || at < 0) continue;
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          return Math.abs(range.getBoundingClientRect().top - time.getBoundingClientRect().top);
        }
        return Number.NaN;
      });

      expect(apart).toBeLessThan(2);
    });
  }
});

test.describe('contact section in print', { tag: '@cross-browser' }, () => {
  test('prints as one column that stays inside the page', async ({ page }) => {
    await page.setViewportSize({ width: WIDTH.A4_PRINT, height: 1123 });
    await page.emulateMedia({ media: 'print' });
    await page.goto('/');
    await scrollToCenter(page.locator('.contact-timezone'));
    const box = await page.locator('.contact-layout').evaluate((layout) => {
      const main = (layout.querySelector('.contact-main') as Element).getBoundingClientRect();
      const panel = (layout.querySelector('.contact-timezone') as Element).getBoundingClientRect();
      return {
        columns: getComputedStyle(layout).gridTemplateColumns.split(' ').length,
        panelBelowMain: panel.top >= main.bottom - 1,
      };
    });

    expect(box.columns, 'one column at page width').toBe(1);
    expect(box.panelBelowMain, 'the panel follows the form column').toBe(true);
    expect(await pageOverflowOf(page)).toEqual([]);
  });
});

test.describe('contact timezone panel clocks', { tag: '@cross-browser' }, () => {
  test.use({ timezoneId: 'Europe/Berlin', locale: 'en-US' });

  test('the clocks tick while the panel is on screen', async ({ page }) => {
    const panel = await openPanel(page);
    const erik = panel.getByTestId('ctz-clock-erik');
    await expect(erik).toHaveText(CLOCK_PATTERN);
    const first = await erik.textContent();
    await expect.poll(async () => erik.textContent(), { timeout: TICK_TIMEOUT_MS }).not.toBe(first);
  });
});

const TIMEZONE_CHUNK_MARKER = 'ctz-announce';
const TAP_TARGET_PX = 44;
const UNKNOWN_TIME = '--:--';
const NARROW_WIDTHS = [WIDTH.PHONE_NARROW, 375, WIDTH.DESKTOP] as const;
const LOCALE_PATHS = [
  { path: '/', locale: SITE_LOCALE.en },
  { path: '/pt', locale: SITE_LOCALE.pt },
] as const;

async function dropTimezoneScript(page: Page): Promise<void> {
  await page.route('**/_next/static/chunks/**/*.js', async (route) => {
    if (route.request().method() === 'HEAD') return route.continue();
    const response = await route.fetch();
    const body = await response.text();
    return body.includes(TIMEZONE_CHUNK_MARKER) ? route.abort() : route.fulfill({ response, body });
  });
}

async function reachFailedPanel(page: Page, path: string): Promise<Locator> {
  await dropTimezoneScript(page);
  await page.goto(path);
  await scrollToClockPanel(page);
  const section = page.locator('.contact-timezone');
  await expect(section.locator('.ctz-failed > [role="alert"]')).toBeVisible({
    timeout: ISLAND_READY_TIMEOUT_MS,
  });
  return section;
}

for (const { path, locale } of LOCALE_PATHS) {
  const copy = contactCopy[locale].timezone;

  test(`says the live clock did not load at every width on ${path}`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await page.setViewportSize({ width: NARROW_WIDTHS[0], height: DESKTOP.height });
    const section = await reachFailedPanel(page, path);

    for (const width of NARROW_WIDTHS) {
      await page.setViewportSize({ width, height: DESKTOP.height });
      await scrollToClockPanel(page);
      const at = `at ${width}px`;
      await expect(section.getByRole('alert'), at).toHaveText(copy.failed);
      await expect(section.getByText(copy.erikHours), at).toBeVisible();
      await expect(section.getByText(UNKNOWN_TIME).filter({ visible: true }), at).toHaveCount(0);
      await expect(section.locator('.ctz-map'), at).toBeVisible();
      const retry = section.getByRole('button', { name: copy.retry });
      expect((await retry.boundingBox())?.height, at).toBeGreaterThanOrEqual(TAP_TARGET_PX);
      expect(await pageOverflowOf(page), at).toEqual([]);
    }
    await drainRoutes(page);
  });
}

test('loads the live clock from the keyboard and keeps the typed message', {
  tag: '@cross-browser',
}, async ({ page }) => {
  const copy = contactCopy[SITE_LOCALE.en].timezone;
  const section = await reachFailedPanel(page, '/');
  const message = page.getByLabel(MESSAGE_LABEL);
  await message.fill('half a sentence');
  const documents: string[] = [];
  page.on('request', (sent) => {
    if (sent.isNavigationRequest()) documents.push(sent.url());
  });
  await drainRoutes(page);

  await scrollToClockPanel(page);
  await section.getByRole('button', { name: copy.retry }).press('Enter');

  await expect(page.getByTestId('contact-timezone')).toBeVisible({
    timeout: ISLAND_READY_TIMEOUT_MS,
  });
  await expect(message).toHaveValue('half a sentence');
  await expect(section.getByRole('group', { name: copy.panelLabel })).toBeFocused();
  await expect(section.getByRole('status').filter({ hasText: copy.loaded })).toHaveCount(1);
  expect(documents).toEqual([]);
});

async function removeTimezoneScript(page: Page, answer: Promise<void>): Promise<void> {
  let removed: string | undefined;
  await page.route('**/_next/static/chunks/**/*.js', async (route) => {
    const sent = route.request();
    if (sent.method() === 'HEAD') {
      if (sent.url() !== removed) return route.continue();
      await answer;
      return route.fulfill({ status: HTTP_NOT_FOUND });
    }
    const response = await route.fetch();
    const body = await response.text();
    if (!body.includes(TIMEZONE_CHUNK_MARKER)) return route.fulfill({ response, body });
    removed = sent.url();
    return route.fulfill({ status: HTTP_NOT_FOUND });
  });
}

function documentsAsked(page: Page): string[] {
  const documents: string[] = [];
  page.on('request', (sent) => {
    if (sent.isNavigationRequest() && sent.frame() === page.mainFrame()) documents.push(sent.url());
  });
  return documents;
}

for (const { path, locale } of LOCALE_PATHS) {
  const copy = contactCopy[locale].timezone;

  test(`keeps a half typed message when the clock file is gone on ${path}`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    const typed = Promise.withResolvers<void>();
    await removeTimezoneScript(page, typed.promise);
    const documents = documentsAsked(page);
    await page.goto(path);
    await scrollToClockPanel(page);
    const message = page.locator('#sec-contact textarea');
    await message.fill('half a sentence');
    await scrollToClockPanel(page);
    const section = page.locator('.contact-timezone');
    const button = section.getByRole('button', { name: copy.retry });
    await button.focus();
    typed.resolve();

    const reload = section.getByRole('button', { name: copy.reload });
    await expect(reload).toBeFocused({ timeout: ISLAND_READY_TIMEOUT_MS });
    await expect(section.getByRole('alert')).toHaveText(copy.stale);
    await expect(section.getByRole('button', { name: copy.retry })).toHaveCount(0);
    await expect(message).toHaveValue('half a sentence');
    expect(await pageOverflowOf(page)).toEqual([]);
    expect(documents).toHaveLength(1);
    await drainRoutes(page);
  });
}

test('loads the page again, hash and query included, only when the visitor asks', {
  tag: '@cross-browser',
}, async ({ page }) => {
  const copy = contactCopy[SITE_LOCALE.en].timezone;
  const address = '/?ref=a#sec-contact';
  const section = await reachFailedPanel(page, address);
  await drainRoutes(page);
  await removeTimezoneScript(page, Promise.resolve());
  const documents = documentsAsked(page);

  await scrollToClockPanel(page);
  await section.getByRole('button', { name: copy.retry }).press('Enter');

  const reload = section.getByRole('button', { name: copy.reload });
  await expect(reload).toBeVisible({ timeout: ISLAND_READY_TIMEOUT_MS });
  expect(documents).toEqual([]);
  await drainRoutes(page);
  await reload.press('Enter');
  await expect.poll(() => documents.length).toBe(1);
  expect(page.url().endsWith(address)).toBe(true);
});

test('states the hours and hides the unknown times without script', {
  tag: '@cross-browser',
}, async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  const section = page.locator('.contact-timezone');

  await expect(section.getByText(contactCopy[SITE_LOCALE.en].timezone.erikHours)).toBeVisible();
  await expect(section.getByText(UNKNOWN_TIME).filter({ visible: true })).toHaveCount(0);
  await expect(section.getByRole('button')).toHaveCount(0);
  await context.close();
});
