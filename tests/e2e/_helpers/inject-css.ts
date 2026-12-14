import type { Page } from '@playwright/test';

export async function injectCss(page: Page, css: string): Promise<() => Promise<void>> {
  const sheet = await page.evaluateHandle((text) => {
    const created = new CSSStyleSheet();
    created.replaceSync(text);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, created];
    return created;
  }, css);
  return async () => {
    await sheet.evaluate((created) => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== created);
    });
    await sheet.dispose();
  };
}
