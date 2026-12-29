import type { Page } from '@playwright/test';
import { settleFrames } from '@/tests/e2e/_helpers/geometry';
import { DOCK_MENU, waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';

export const DEFAULT_TEXT = 100;
export const DOUBLE_TEXT = 200;
export const HOME_PATHS = ['/', '/pt'] as const;
export const SCROLLED_PX = 2400;
export const SHARE_LEFT_FOR_THE_PAGE = 0.5;

export async function setTextSize(page: Page, percent: number): Promise<void> {
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = `${size}%`;
  }, percent);
  await settleFrames(page);
}

export async function openAt(
  page: Page,
  viewport: { width: number; height: number },
  path: string,
  percent: number,
): Promise<void> {
  await page.setViewportSize(viewport);
  await freezeMotion(page);
  await gotoSettled(page, path);
  await waitForHydration(page, DOCK_MENU);
  await setTextSize(page, percent);
}

export async function scrollTo(page: Page, top: number): Promise<void> {
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
  await settleFrames(page);
}

export function shareLeftForThePage(page: Page): Promise<number> {
  return page.evaluate(() => {
    const covered = new Set<number>();
    for (const bar of document.querySelectorAll('.status-bar, .mobile-title-bar, .dock')) {
      const box = bar.getBoundingClientRect();
      const bottom = Math.min(window.innerHeight, Math.ceil(box.bottom));
      for (let y = Math.max(0, Math.floor(box.top)); y < bottom; y += 1) covered.add(y);
    }
    return 1 - covered.size / window.innerHeight;
  });
}
