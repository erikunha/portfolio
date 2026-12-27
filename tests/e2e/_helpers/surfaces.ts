import { expect, type Page } from '@playwright/test';
import { settleFrames } from './geometry';

const SCROLL_STEP_PX = 600;
const FRAMES_PER_SCROLL_STEP = 2;
const MOTION_MOUNTED = 'html.type-reveal-ready';
const DEFERRED_ISLAND_HOST = '.ctz-host';
export const DEFERRED_ISLAND = '[data-testid="contact-timezone"]';
const ISLAND_LOAD_TIMEOUT_MS = 20_000;
const OPAQUE_ALPHA = 1;
const HAIRLINE_PX = 2;

type Offender = { selector: string; background: string };

function scrollAndMeasure(page: Page, top: number): Promise<number> {
  return page.evaluate((y) => {
    window.scrollTo(0, y);
    return document.body.scrollHeight;
  }, top);
}

export async function mountDeferredIslands(page: Page): Promise<void> {
  await page.locator(MOTION_MOUNTED).waitFor({ state: 'attached' });
  for (const host of await page.locator(DEFERRED_ISLAND_HOST).all()) {
    await host.evaluate((element) => element.scrollIntoView());
    await expect(host.locator(DEFERRED_ISLAND)).toBeAttached({ timeout: ISLAND_LOAD_TIMEOUT_MS });
  }
  await scrollAndMeasure(page, 0);
}

export async function scrollThroughPage(page: Page): Promise<void> {
  await page.locator(MOTION_MOUNTED).waitFor({ state: 'attached' });
  let height = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < height; y += SCROLL_STEP_PX) {
    height = await scrollAndMeasure(page, y);
    await settleFrames(page, FRAMES_PER_SCROLL_STEP, 'scrollThroughPage');
  }
  await mountDeferredIslands(page);
}

export function translucentSurfaces(page: Page, rootSelector: string) {
  return page.evaluate(
    ([selector, opaque, hairline]) => {
      const CONTROL_TAGS = new Set([
        'A',
        'BUTTON',
        'INPUT',
        'SELECT',
        'TEXTAREA',
        'KBD',
        'SUMMARY',
      ]);
      const alphaOf = (color: string): number => {
        const slash = color.match(/\/\s*([\d.]+)(%?)\s*\)/);
        if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
        const rgba = color.match(/^rgba\((?:[^,]+,){3}\s*([\d.]+)\)/);
        if (rgba) return Number(rgba[1]);
        return color === 'transparent' ? 0 : 1;
      };
      const isFullBox = (style: CSSStyleDeclaration): boolean =>
        [
          style.borderTopWidth,
          style.borderRightWidth,
          style.borderBottomWidth,
          style.borderLeftWidth,
        ].every((width) => Number.parseFloat(width) > 0);
      const isDivider = (el: Element, style: CSSStyleDeclaration): boolean => {
        const rect = el.getBoundingClientRect();
        return !isFullBox(style) && Math.min(rect.width, rect.height) <= hairline;
      };
      const isSurface = (el: Element, style: CSSStyleDeclaration): boolean =>
        !CONTROL_TAGS.has(el.tagName) &&
        el.getClientRects().length > 0 &&
        !isDivider(el, style) &&
        (isFullBox(style) ||
          alphaOf(style.backgroundColor) > 0 ||
          style.backgroundImage !== 'none');
      const hasOpaqueBacking = (el: Element, root: Element): boolean => {
        for (let node: Element | null = el; node; node = node.parentElement) {
          if (alphaOf(getComputedStyle(node).backgroundColor) >= opaque) return true;
          if (node === root) return false;
        }
        return false;
      };
      const nameOf = (el: Element): string =>
        `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList]
          .slice(0, 2)
          .map((name) => `.${name}`)
          .join('')}`;

      const root = document.querySelector(String(selector));
      if (!root) return null;
      for (const animation of document.getAnimations()) animation.cancel();
      const offenders: { selector: string; background: string }[] = [];
      for (const el of [root, ...root.querySelectorAll('*')]) {
        const style = getComputedStyle(el);
        if (!isSurface(el, style)) continue;
        if (hasOpaqueBacking(el, root)) continue;
        offenders.push({ selector: nameOf(el), background: style.backgroundColor });
      }
      return offenders;
    },
    [rootSelector, OPAQUE_ALPHA, HAIRLINE_PX] as const,
  ) as Promise<Offender[] | null>;
}
