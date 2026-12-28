import { TOPBAR_NAV } from '@/content/nav';
import { SITE_LOCALE } from '@/content/site-locale';
import { settleFrames, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { DOCK_MENU, waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const BAR_CONTROLS = ':is(.desktop-topbar, .mobile-title-bar, .dock) :is(a, button):visible';
const HEADER_CONTROLS = '.desktop-topbar :is(a, button)';
const MENU_CONTROLS = '#section-drawer :is(a[href], button)';
const MENU_TRIGGER = '.desktop-topbar .menu-trigger';
const HOME_PATHS = ['/', '/pt'] as const;
const WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_COMPACT,
  WIDTH.PHONE,
  WIDTH.PHONE_WIDE,
  WIDTH.ZOOM_200_SMALL,
  WIDTH.TABLET,
  WIDTH.LAPTOP,
  WIDTH.LAPTOP_NARROW,
  WIDTH.DESKTOP,
  WIDTH.DESKTOP_WIDE,
  WIDTH.LAPTOP_16_INCH,
];
const DROPPING_WIDTHS = [WIDTH.DESKTOP, WIDTH.DESKTOP_WIDE, WIDTH.LAPTOP_16_INCH];
const TEXT_SIZES = [100, 110, 125, 150, 175, 200];
const DOUBLE_TEXT = 200;
const DEFAULT_TEXT = 100;
const HEIGHT = 800;
const SIDEWAYS = { width: WIDTH.SMALL_PHONE_SIDEWAYS, height: WIDTH.PHONE_COMPACT };
const SHARE_LEFT_FOR_THE_PAGE = 0.5;
const SCROLLED_PX = 2400;
const TITLE_BAR_CONTROLS = ['title menu', 'title language en', 'title language pt', 'title home'];
const DOCK_CONTROLS = ['dock section', 'dock section', 'dock section', 'dock hire', 'dock menu'];
const TOP_BAR_CONTROLS = ['top menu', 'top language en', 'top language pt', 'top home'];
const TOP_BAR_ACTIONS = ['top cv', 'top hire'];
const DROPPABLE_CONTROLS = [...TOPBAR_NAV[SITE_LOCALE.en].map(() => 'top page link'), 'top motion'];
function expectedControls(width: number, percent: number): string[] {
  if (width < WIDTH.TABLET) return [...TITLE_BAR_CONTROLS, ...DOCK_CONTROLS].sort();
  if (width < WIDTH.LAPTOP) return [...TOP_BAR_CONTROLS, ...DOCK_CONTROLS].sort();
  const dropped = width < WIDTH.DESKTOP || percent > DEFAULT_TEXT;
  return [...TOP_BAR_CONTROLS, ...TOP_BAR_ACTIONS, ...(dropped ? [] : DROPPABLE_CONTROLS)].sort();
}

async function setTextSize(page: Page, percent: number): Promise<void> {
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = `${size}%`;
  }, percent);
  await settleFrames(page);
}

async function open(
  page: Page,
  viewport: { width: number; height: number },
  path: string,
): Promise<void> {
  await page.setViewportSize(viewport);
  await freezeMotion(page);
  await gotoSettled(page, path);
  await waitForHydration(page, DOCK_MENU);
}

function shownControls(page: Page): Promise<string[]> {
  return page.locator(BAR_CONTROLS).evaluateAll((controls) => {
    const bars = [
      ['.dock', 'dock'],
      ['.mobile-title-bar', 'title'],
      ['.desktop-topbar', 'top'],
    ] as const;
    const kinds = [
      ['.menu-trigger', 'menu'],
      ['[data-lang-switch] a', 'language'],
      ['.brand-link', 'home'],
      ['.topbar-link', 'page link'],
      ['.topbar-action-toggle', 'motion'],
      ['.topbar-action-outline', 'cv'],
      ['.topbar-action-solid', 'hire'],
      ['.dock-hire', 'hire'],
      ['.dock > button', 'menu'],
      ['.dock > a', 'section'],
    ] as const;
    return controls
      .map((control) => {
        const bar = bars.find(([selector]) => control.closest(selector))?.[1];
        const kind = kinds.find(([selector]) => control.matches(selector))?.[1];
        const language = kind === 'language' ? ` ${control.getAttribute('hreflang')}` : '';
        return `${bar} ${kind ?? control.outerHTML}${language}`;
      })
      .sort();
  });
}

function brokenControls(page: Page): Promise<string[]> {
  return page.locator(BAR_CONTROLS).evaluateAll((controls) => {
    const screen = document.documentElement.clientWidth;
    const named = (control: Element) =>
      control.getAttribute('aria-label') ?? control.textContent ?? '';
    const boxes = controls.map((control) => control.getBoundingClientRect());
    const broken: string[] = [];
    controls.forEach((control, index) => {
      const box = boxes[index] as DOMRect;
      if (box.left < -1 || box.right > screen + 1) broken.push(`off screen: ${named(control)}`);
      const texts = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
      let cut = false;
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        if ((text.parentElement?.offsetWidth ?? 0) <= 1) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        cut ||= [...range.getClientRects()].some(
          (rect) => rect.left < box.left - 1 || rect.right > box.right + 1,
        );
      }
      if (cut) broken.push(`cut label: ${named(control)}`);
      boxes.slice(index + 1).forEach((other, offset) => {
        const across = Math.min(box.right, other.right) - Math.max(box.left, other.left);
        const down = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top);
        if (across > 1 && down > 1) {
          broken.push(
            `overlap: ${named(control)} and ${named(controls[index + offset + 1] as Element)}`,
          );
        }
      });
    });
    return broken;
  });
}

for (const width of WIDTHS) {
  for (const path of HOME_PATHS) {
    test(`every bar control stays whole and on screen as text grows at ${width}px on ${path}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await open(page, { width, height: HEIGHT }, path);
      for (const percent of TEXT_SIZES) {
        await setTextSize(page, percent);
        expect(await shownControls(page), `controls at ${percent}%`).toEqual(
          expectedControls(width, percent),
        );
        expect(await brokenControls(page), `at ${percent}%`).toEqual([]);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
          `sideways scroll at ${percent}%`,
        ).toBeLessThanOrEqual(0);
      }
    });
  }
}

for (const width of DROPPING_WIDTHS) {
  for (const path of HOME_PATHS) {
    test(`the menu reaches every link the header drops for large text at ${width}px on ${path}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await open(page, { width, height: HEIGHT }, path);
      await setTextSize(page, DOUBLE_TEXT);

      const dropped = await page
        .locator(HEADER_CONTROLS)
        .evaluateAll((controls) =>
          controls
            .filter((control) => !control.checkVisibility())
            .map((control) => control.getAttribute('href') ?? control.getAttribute('data-motion')),
        );
      expect(dropped.length).toBeGreaterThan(0);

      await page.locator(MENU_TRIGGER).click();
      await expect(page.locator('#section-drawer')).toBeVisible();
      const offered = await page
        .locator(MENU_CONTROLS)
        .evaluateAll((controls) =>
          controls.map((control) =>
            control.hasAttribute('data-motion-toggle') ? 'motion' : control.getAttribute('href'),
          ),
        );
      for (const target of dropped) {
        const wanted = target === 'on' || target === 'off' ? 'motion' : target;
        expect(
          offered.some((href) => href === wanted || (!!wanted && href?.endsWith(wanted))),
          `menu offers ${wanted} among ${offered.join(' ')}`,
        ).toBe(true);
      }
    });
  }
}

for (const path of HOME_PATHS) {
  test(`at twice the text size a phone held sideways keeps half for the page on ${path}`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await open(page, SIDEWAYS, path);
    await setTextSize(page, DOUBLE_TEXT);
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), SCROLLED_PX);
    await settleFrames(page);

    const share = await page.evaluate(() => {
      const covered = new Set<number>();
      for (const bar of document.querySelectorAll('.status-bar, .mobile-title-bar, .dock')) {
        const box = bar.getBoundingClientRect();
        const bottom = Math.min(window.innerHeight, Math.ceil(box.bottom));
        for (let y = Math.max(0, Math.floor(box.top)); y < bottom; y += 1) covered.add(y);
      }
      return 1 - covered.size / window.innerHeight;
    });
    expect(share).toBeGreaterThanOrEqual(SHARE_LEFT_FOR_THE_PAGE);
    expect(await shownControls(page)).toEqual(expectedControls(SIDEWAYS.width, DOUBLE_TEXT));
    expect(await brokenControls(page)).toEqual([]);
  });
}
