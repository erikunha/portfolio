import { TOPBAR_NAV } from '@/content/nav';
import { SITE_LOCALE } from '@/content/site-locale';
import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { DOCK_MENU, waitForHydration } from '@/tests/e2e/_helpers/hydration';
import {
  DEFAULT_TEXT,
  DOUBLE_TEXT,
  HOME_PATHS,
  openAt,
  SCROLLED_PX,
  SHARE_LEFT_FOR_THE_PAGE,
  scrollTo,
  setTextSize,
  shareLeftForThePage,
} from '@/tests/e2e/_helpers/large-text';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const BAR_CONTROLS = ':is(.desktop-topbar, .mobile-title-bar, .dock) :is(a, button):visible';
const HEADER_CONTROLS = '.desktop-topbar :is(a, button)';
const MENU_CONTROLS = '#section-drawer :is(a[href], button)';
const MENU_TRIGGER = '.desktop-topbar .menu-trigger';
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
const HEIGHT = 800;
const SIDEWAYS = { width: WIDTH.SMALL_PHONE_SIDEWAYS, height: WIDTH.PHONE_COMPACT };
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

function shownControls(page: Page): Promise<string[]> {
  return page.locator(BAR_CONTROLS).evaluateAll((controls) => {
    const tagged = (entries: readonly (readonly [string, string])[]) =>
      new Map(
        entries.flatMap(([selector, name]) =>
          [...document.querySelectorAll(selector)].map((element) => [element, name] as const),
        ),
      );
    const bars = tagged([
      ['.dock :is(a, button)', 'dock'],
      ['.mobile-title-bar :is(a, button)', 'title'],
      ['.desktop-topbar :is(a, button)', 'top'],
    ]);
    const kinds = tagged([
      ['.menu-trigger', 'menu'],
      ['[data-lang-switch] a', 'language'],
      ['.brand-link', 'home'],
      ['.topbar-link', 'page link'],
      ['.topbar-action-toggle', 'motion'],
      ['.topbar-action-outline', 'cv'],
      ['.topbar-action-solid', 'hire'],
      ['.dock-hire', 'hire'],
      ['.dock > button:not(.dock-hire)', 'menu'],
      ['.dock > a:not(.dock-hire)', 'section'],
    ]);
    return controls
      .map((control) => {
        const kind = kinds.get(control);
        const language = kind === 'language' ? ` ${control.getAttribute('hreflang')}` : '';
        return `${bars.get(control)} ${kind ?? control.outerHTML}${language}`;
      })
      .sort();
  });
}

function offScreenControls(page: Page): Promise<string[]> {
  return page.locator(BAR_CONTROLS).evaluateAll((controls) => {
    const screen = document.documentElement.clientWidth;
    return controls
      .filter((control) => {
        const box = control.getBoundingClientRect();
        return box.left < -1 || box.right > screen + 1;
      })
      .map((control) => `off screen: ${control.getAttribute('aria-label') ?? control.textContent}`);
  });
}

function cutControlLabels(page: Page): Promise<string[]> {
  return page.locator(BAR_CONTROLS).evaluateAll((controls) => {
    const textRects = (control: Element) => {
      const texts = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
      const rects: DOMRect[] = [];
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        if ((text.parentElement?.offsetWidth ?? 0) <= 1) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        rects.push(...range.getClientRects());
      }
      return rects;
    };
    return controls
      .filter((control) => {
        const box = control.getBoundingClientRect();
        return textRects(control).some(
          (rect) => rect.left < box.left - 1 || rect.right > box.right + 1,
        );
      })
      .map((control) => `cut label: ${control.getAttribute('aria-label') ?? control.textContent}`);
  });
}

function overlappingControls(page: Page): Promise<string[]> {
  return page.locator(BAR_CONTROLS).evaluateAll((controls) => {
    const drawn = controls.map((control) => ({
      name: control.getAttribute('aria-label') ?? control.textContent,
      box: control.getBoundingClientRect(),
    }));
    const overlap = (one: DOMRect, other: DOMRect) =>
      Math.min(one.right, other.right) - Math.max(one.left, other.left) > 1 &&
      Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 1;
    return drawn.flatMap((one, index) =>
      drawn
        .slice(index + 1)
        .filter((other) => overlap(one.box, other.box))
        .map((other) => `overlap: ${one.name} and ${other.name}`),
    );
  });
}

async function brokenControls(page: Page): Promise<string[]> {
  const found = await Promise.all([
    offScreenControls(page),
    cutControlLabels(page),
    overlappingControls(page),
  ]);
  return found.flat();
}

for (const width of WIDTHS) {
  for (const path of HOME_PATHS) {
    test(`every bar control stays whole and on screen as text grows at ${width}px on ${path}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, { width, height: HEIGHT }, path, DEFAULT_TEXT);
      for (const percent of TEXT_SIZES) {
        await setTextSize(page, percent);
        expect(await shownControls(page), `controls at ${percent}%`).toEqual(
          expectedControls(width, percent),
        );
        expect(await brokenControls(page), `at ${percent}%`).toEqual([]);
      }
    });
  }
}

for (const width of DROPPING_WIDTHS) {
  for (const path of HOME_PATHS) {
    test(`the menu reaches every link the header drops for large text at ${width}px on ${path}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, { width, height: HEIGHT }, path, DOUBLE_TEXT);

      const dropped = await page
        .locator(HEADER_CONTROLS)
        .evaluateAll((controls) =>
          controls
            .filter((control) => !control.checkVisibility())
            .map((control) => control.getAttribute('href') ?? control.getAttribute('data-motion')),
        );
      expect(dropped.length).toBeGreaterThan(0);

      await waitForHydration(page, DOCK_MENU);
      await page.locator(MENU_TRIGGER).click();
      await expect(page.locator('#section-drawer')).toBeVisible();
      const offered = await page
        .locator(MENU_CONTROLS)
        .evaluateAll((controls) =>
          controls.map((control) =>
            control.hasAttribute('data-motion-toggle') ? 'motion' : control.getAttribute('href'),
          ),
        );
      const menu = offered.map((href) => `${href}\n`).join('');
      const missing = dropped
        .map((target) => (target === 'on' || target === 'off' ? 'motion' : target))
        .filter((wanted) => !wanted || !menu.includes(`${wanted}\n`));
      expect(missing, `menu offers ${offered.join(' ')}`).toEqual([]);
    });
  }
}

for (const path of HOME_PATHS) {
  test(`at twice the text size a phone held sideways keeps half for the page on ${path}`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openAt(page, SIDEWAYS, path, DOUBLE_TEXT);
    await scrollTo(page, SCROLLED_PX);

    expect(await shareLeftForThePage(page)).toBeGreaterThanOrEqual(SHARE_LEFT_FOR_THE_PAGE);
    expect(await shownControls(page)).toEqual(expectedControls(SIDEWAYS.width, DOUBLE_TEXT));
    expect(await brokenControls(page)).toEqual([]);
  });
}
