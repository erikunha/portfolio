import type { Page } from '@playwright/test';

export const TEXT_SPACING_STYLE = `
  * {
    line-height: 1.5 !important;
    letter-spacing: 0.12em !important;
    word-spacing: 0.16em !important;
  }
  p {
    margin-bottom: 2em !important;
  }
`;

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
