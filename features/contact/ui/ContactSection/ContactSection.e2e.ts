import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { boxOf, VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const PHONE = VIEWPORTS.PHONE;
const DESKTOP = { width: WIDTH.DESKTOP, height: 900 };
const SCROLL_MARGIN_PX = 100;
const COMPACT_TARGET_PX = 28;
const TOUCH_TARGET_PX = 44;
const FACT_COUNT = 5;
const SAME_LINE_PX = 4;
const GOLDEN_RATIO = 1.618;
const GOLDEN_PRECISION = 1;
const MAX_HEIGHT_RATIO = 1.3;
const ISLAND_LOAD_TIMEOUT_MS = 20_000;
const CONTACT_FORM_SELECTOR = '[data-testid="contact-form"]';

async function scrollToSelector(page: Page, selector: string): Promise<void> {
  await page.evaluate(
    ({ target, margin }) =>
      window.scrollTo(
        0,
        (document.querySelector(target) as HTMLElement).getBoundingClientRect().top +
          window.scrollY -
          margin,
      ),
    { target: selector, margin: SCROLL_MARGIN_PX },
  );
}

test.describe('ContactSection', () => {
  test('the form column leads and the panel column follows at 1280', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await expect(page.locator('.contact-timezone')).toBeVisible();

    const layout = await page.locator('.contact-layout').evaluate((element) => {
      const main = element.querySelector('.contact-main') as Element;
      const panel = element.querySelector('.contact-timezone') as Element;
      const mainBox = main.getBoundingClientRect();
      const panelBox = panel.getBoundingClientRect();
      return {
        columns: getComputedStyle(element).gridTemplateColumns.split(' '),
        mainWidth: mainBox.width,
        panelWidth: panelBox.width,
        mainRight: mainBox.right,
        panelLeft: panelBox.left,
        mainHeight: mainBox.height,
        panelHeight: panelBox.height,
        position: getComputedStyle(panel).position,
      };
    });

    expect(layout.columns, 'two columns').toHaveLength(2);
    expect(layout.panelLeft, 'the panel sits right of the form column').toBeGreaterThan(
      layout.mainRight,
    );
    expect(
      layout.mainWidth / layout.panelWidth,
      'the form column is the golden ratio of the panel column',
    ).toBeCloseTo(GOLDEN_RATIO, GOLDEN_PRECISION);
    expect(layout.position, 'the panel scrolls with the page').toBe('static');
    expect(
      Math.max(layout.mainHeight, layout.panelHeight) /
        Math.min(layout.mainHeight, layout.panelHeight),
      'neither column leaves the other half empty',
    ).toBeLessThan(MAX_HEIGHT_RATIO);
  });

  test('the channels block follows the form in the left column with five facts under it', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    const main = page.locator('.contact-main');
    await scrollToSelector(page, '.contact-channels');
    const channels = main.locator('.contact-channels');
    await expect(
      channels.getByRole('heading', { name: contactCopy[SITE_LOCALE.en].channels.title }),
    ).toBeVisible();
    await expect(channels.locator('a[href^="mailto:"]')).toBeVisible();
    await expect(
      channels.getByRole('button', { name: contactCopy[SITE_LOCALE.en].section.copyEmail }),
    ).toBeVisible();
    await expect(channels.getByRole('link', { name: /MESSAGE_ON_LINKEDIN/ })).toHaveAttribute(
      'href',
      contactCopy[SITE_LOCALE.en].section.linkedinHref,
    );
    await expect(
      channels.getByRole('link', {
        name: contactCopy[SITE_LOCALE.en].channels.githubAccessibleLabel,
      }),
    ).toBeVisible();
    await expect(main.locator('.contact-reach .contact-fact')).toHaveCount(FACT_COUNT);
    await expect(main.locator('.contact-fact dt', { hasText: /^tz$/ })).toHaveCount(0);
    await expect(main.locator('footer')).toHaveCount(0);
  });

  for (const path of ['/', '/pt']) {
    test(`every fact label fits its column and the values share one edge on ${path}`, async ({
      page,
    }) => {
      await page.setViewportSize(DESKTOP);
      await page.goto(path);
      const facts = page.locator('#sec-contact .contact-fact');
      await scrollToCenter(facts.first());
      const layout = await facts.evaluateAll((rows) =>
        rows.map((row) => {
          const dt = row.querySelector('dt') as HTMLElement;
          const dd = row.querySelector('dd') as HTMLElement;
          const range = document.createRange();
          range.selectNodeContents(dt);
          return {
            labelRight: range.getBoundingClientRect().right,
            valueLeft: dd.getBoundingClientRect().left,
          };
        }),
      );
      expect(layout.length).toBeGreaterThan(0);
      for (const { labelRight, valueLeft } of layout) {
        expect(labelRight).toBeLessThanOrEqual(valueLeft);
      }
      expect(new Set(layout.map(({ valueLeft }) => Math.round(valueLeft))).size).toBe(1);
    });
  }

  test('the timezone panel holds the clocks and no channel at 1280', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    const panel = page.locator('.contact-timezone');
    await scrollToSelector(page, '.contact-timezone');
    await expect(
      panel.getByRole('heading', { name: contactCopy[SITE_LOCALE.en].timezone.title }),
    ).toBeVisible();
    await expect(panel.getByTestId('contact-timezone')).toBeVisible({
      timeout: ISLAND_LOAD_TIMEOUT_MS,
    });
    await expect(panel.locator('a[href^="mailto:"]')).toHaveCount(0);
    await expect(panel.locator('.contact-fact')).toHaveCount(0);
  });

  test('the form card border is the timezone panel border at 1280', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    const panel = page.locator('.contact-timezone');
    await expect(page.locator('.contact-chrome').first()).toBeVisible({
      timeout: ISLAND_LOAD_TIMEOUT_MS,
    });
    const shell = page.locator('.contact-shell:not(.contact-loading)').first();
    await expect(panel).toBeVisible();
    await expect(shell).toBeVisible();
    const colors = await page.evaluate(() => {
      const styleOf = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`${selector} is not in the page`);
        return getComputedStyle(element);
      };
      return {
        panel: styleOf('.contact-timezone').borderTopColor,
        shell: styleOf('.contact-shell:not(.contact-loading)').borderTopColor,
        panelDivider: styleOf('.contact-timezone .panel-head').borderBottomColor,
        shellDivider: styleOf('.contact-chrome').borderBottomColor,
      };
    });
    expect(colors.panel).toMatch(/^rgba?\(/);
    expect(colors.panel).not.toBe('rgba(0, 0, 0, 0)');
    expect(colors.shell).toBe(colors.panel);
    expect(colors.shellDivider).toBe(colors.panelDivider);
  });

  test('the blocks stack form, channels, facts, panel at 390', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    await expect(page.locator('.contact-timezone')).toBeVisible();
    const tops = await page.locator('.contact-layout').evaluate((element) => {
      const top = (selector: string) =>
        (element.querySelector(selector) as Element).getBoundingClientRect().top;
      return {
        columns: getComputedStyle(element).gridTemplateColumns.split(' ').length,
        form: top('.contact-main > :first-child'),
        channels: top('.contact-channels'),
        facts: top('.contact-facts'),
        panel: top('.contact-timezone'),
      };
    });

    expect(tops.columns, 'one column on a phone').toBe(1);
    expect(tops.channels, 'channels come after the form').toBeGreaterThan(tops.form);
    expect(tops.facts, 'facts come after the channels').toBeGreaterThan(tops.channels);
    expect(tops.panel, 'the panel comes after the facts').toBeGreaterThan(tops.facts);
  });

  test('on a phone the rows stack into a column and the two clocks share one', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    await scrollToSelector(page, '.contact-timezone');
    await expect(page.getByTestId('ctz-clock-you')).toBeVisible({
      timeout: ISLAND_LOAD_TIMEOUT_MS,
    });
    const stacked = await page.locator('.contact-layout').evaluate((layout) => {
      const rect = (element: Element | null) => (element as Element).getBoundingClientRect();
      const below = (rows: Element[], first: string, second: string) =>
        rows.map(
          (row) => rect(row.querySelector(second)).top >= rect(row.querySelector(first)).bottom - 1,
        );
      return {
        channelRows: below([...layout.querySelectorAll('.contact-channel-row')], 'dt', 'dd'),
        factRows: below([...layout.querySelectorAll('.contact-fact')], 'dt', 'dd'),
        erik: rect(layout.querySelector('[data-testid="ctz-clock-erik"]')).toJSON(),
        you: rect(layout.querySelector('[data-testid="ctz-clock-you"]')).toJSON(),
        slotButton:
          rect(layout.querySelector('.ctz-propose')).top >=
          rect(layout.querySelector('.ctz-slot-body')).bottom - 1,
      };
    });

    expect(stacked.channelRows.length).toBeGreaterThan(0);
    expect(stacked.channelRows.every(Boolean), 'each channel label sits above its value').toBe(
      true,
    );
    expect(stacked.factRows.every(Boolean), 'each fact label sits above its value').toBe(true);
    expect(stacked.you.top, 'the two clocks share one row').toBeCloseTo(stacked.erik.top, 0);
    expect(stacked.you.left, 'the visitor clock is on the right').toBeGreaterThanOrEqual(
      stacked.erik.right,
    );
    expect(stacked.slotButton, 'the propose button sits under the slot').toBe(true);
  });

  test('the channel links and the copy button are touch targets on a phone', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    await scrollToSelector(page, '.contact-channels');
    const channels = page.locator('.contact-channels');
    const targets = [
      channels.locator('a[href^="mailto:"]'),
      channels.getByRole('button', { name: contactCopy[SITE_LOCALE.en].section.copyEmail }),
      channels.getByRole('link', { name: /MESSAGE_ON_LINKEDIN/ }),
      channels.getByRole('link', {
        name: contactCopy[SITE_LOCALE.en].channels.githubAccessibleLabel,
      }),
    ];

    for (const target of targets) {
      await expect(target).toBeVisible();
      const box = await target.boundingBox();
      expect(box?.height ?? 0, 'at least 44px tall').toBeGreaterThanOrEqual(TOUCH_TARGET_PX);
    }
  });

  for (const width of [WIDTH.LAPTOP, WIDTH.LAPTOP_MID, WIDTH.DESKTOP]) {
    test(`each fact keeps its label on the value's line at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await scrollToSelector(page, '.contact-facts');
      const rows = await page.locator('.contact-fact').evaluateAll((facts) =>
        facts.map((fact) => {
          const label = fact.querySelector('dt')?.getBoundingClientRect();
          const value = fact.querySelector('dd')?.getBoundingClientRect();
          return {
            label: fact.querySelector('dt')?.textContent,
            lineOffset: Math.abs((label?.top ?? 0) - (value?.top ?? 0)),
            labelRight: label?.right ?? 0,
            valueLeft: value?.left ?? 0,
          };
        }),
      );

      expect(rows).toHaveLength(FACT_COUNT);
      for (const row of rows) {
        expect(
          row.lineOffset,
          `${row.label} sits on the first line of its value`,
        ).toBeLessThanOrEqual(SAME_LINE_PX);
        expect(row.valueLeft, `${row.label} value starts right of its label`).toBeGreaterThan(
          row.labelRight,
        );
      }
    });
  }

  for (const width of [WIDTH.LAPTOP_COMPACT, WIDTH.LAPTOP, WIDTH.LAPTOP_MID]) {
    test(`the two clocks stay side by side at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await scrollToSelector(page, '.contact-timezone');
      const erik = page.getByTestId('ctz-clock-erik');
      const you = page.getByTestId('ctz-clock-you');
      await expect(erik).toBeVisible({ timeout: ISLAND_LOAD_TIMEOUT_MS });
      await expect(you).toBeVisible({ timeout: ISLAND_LOAD_TIMEOUT_MS });
      const [erikBox, youBox] = await Promise.all([
        boxOf(erik, 'the Erik clock'),
        boxOf(you, 'the visitor clock'),
      ]);

      expect(Math.abs(erikBox.y - youBox.y), 'both clocks share a row').toBeLessThanOrEqual(
        SAME_LINE_PX,
      );
      expect(youBox.x > erikBox.x + erikBox.width).toBe(true);
    });
  }

  test('the error summary reads as one line and draws no focus ring', async ({ page }) => {
    await page.goto('/#sec-contact');
    await waitForHydration(page, CONTACT_FORM_SELECTOR);
    const send = page.locator('#sec-contact form').getByRole('button', { name: /EXECUTE_SEND/ });
    const summary = page.locator('.contact-alert');
    await send.click();
    await expect(summary).toBeVisible();
    await expect(summary).toContainText('! 3 fields need fixing:');
    await expect(summary.locator('ul')).toHaveCount(0);
    await expect(summary.locator('a')).toHaveCount(3);

    const outline = await summary.evaluate((element) => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
    });
    expect(
      outline.style,
      'the summary is a container, not a control: it draws no focus ring of its own',
    ).toBe('none');
  });

  test('the contact copy control sits next to the address', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    const row = page.locator('.contact-channels-body > div').first();
    const address = row.locator('a[href^="mailto:"]');
    const copy = row.getByRole('button', { name: contactCopy[SITE_LOCALE.en].section.copyEmail });
    await expect(address).toBeVisible();
    await expect(copy).toBeVisible();
    const boxes = await row.evaluate((element) => {
      const link = element.querySelector('a')?.getBoundingClientRect();
      const button = element.querySelector('button')?.getBoundingClientRect();
      return {
        linkRight: link?.right ?? 0,
        buttonLeft: button?.left ?? 0,
        linkCenter: (link?.top ?? 0) + (link?.height ?? 0) / 2,
        buttonCenter: (button?.top ?? 0) + (button?.height ?? 0) / 2,
        buttonHeight: button?.height ?? 0,
        touch: matchMedia('(pointer: coarse)').matches,
      };
    });
    expect(
      boxes.buttonLeft,
      'the copy control sits beside the address, not under it',
    ).toBeGreaterThanOrEqual(boxes.linkRight);
    expect(
      Math.abs(boxes.buttonCenter - boxes.linkCenter),
      'the copy control shares the address line',
    ).toBeLessThanOrEqual(2);
    expect(
      boxes.buttonHeight,
      'the copy control is compact with a fine pointer and a touch target with a coarse one',
    ).toBeLessThanOrEqual(boxes.touch ? TOUCH_TARGET_PX : COMPACT_TARGET_PX);
  });
});
