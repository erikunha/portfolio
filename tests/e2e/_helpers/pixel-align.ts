import type { Locator, Page } from '@playwright/test';

export async function withWholePixelTop<T>(
  page: Page,
  element: Locator,
  capture: () => Promise<T>,
): Promise<T> {
  const previous = await page.evaluate(() => document.body.style.paddingTop);
  await element.evaluate((node) => {
    const top = node.getBoundingClientRect().top + window.scrollY;
    const { body } = document;
    const padding = Number.parseFloat(getComputedStyle(body).paddingTop);
    body.style.paddingTop = `${padding + Math.ceil(top) - top}px`;
  });
  try {
    return await capture();
  } finally {
    await page.evaluate((value) => {
      document.body.style.paddingTop = value;
    }, previous);
  }
}
