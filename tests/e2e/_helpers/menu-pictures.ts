import type { Page } from '@playwright/test';

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800"><rect width="1280" height="800" fill="#00ff41"/></svg>';

export async function stubMenuPictures(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route('**/menu-shots/**', (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: 'image/svg+xml', body: PICTURE });
  });
  return asked;
}

export const menuSettled = (page: Page) =>
  page.waitForFunction(() => {
    const panel = document.getElementById('section-drawer');
    return (
      !!panel?.getElementsByClassName('wm-view')[0] &&
      !panel.getAnimations({ subtree: true }).some((running) => running instanceof CSSTransition)
    );
  });
