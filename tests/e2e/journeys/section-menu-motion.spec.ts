import { MOTION_BODY_STATE } from '@/lib/motion/motion-change';
import { openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { menuSettled, stubMenuPictures } from '@/tests/e2e/_helpers/menu-pictures';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

for (const motion of Object.values(MOTION_BODY_STATE)) {
  test(`the menu preview and selection line follow MOTION in ${motion} mode`, {
    tag: '@cross-browser',
  }, async ({ page, isMobile }) => {
    test.skip(isMobile, 'the desktop menu uses a hovering pointer and a strip of clips');
    const menu = page.locator('#section-drawer');
    const item = menu.locator('.wm-item[data-sec="sec-projects"]');
    const shot = menu.locator('.wm-shot[data-on]');
    const clip = menu.locator('.wm-clip[data-on]');
    await stubMenuPictures(page);
    await gotoSettled(page, '/');
    await openSectionMenu(page);
    await menuSettled(page);
    await expect(shot).toHaveAttribute('data-sec', 'bio');
    if (motion === MOTION_BODY_STATE.reduce) await menu.locator('[data-motion-toggle]').click();
    await expect(page.locator('body')).toHaveAttribute('data-motion', motion);

    await item.hover();
    await expect(item).toHaveAttribute('data-on', '');
    await expect(shot).toHaveAttribute('data-sec', 'sec-projects');
    await expect(clip).toHaveAttribute('data-sec', 'sec-projects');

    const head = await clip.evaluate((node) => getComputedStyle(node, '::after').animationName);
    const scan = await shot
      .locator('.wm-screen')
      .evaluate((node) => getComputedStyle(node, '::after').animationName);
    const line = await item.evaluate((node) => {
      const style = getComputedStyle(node, '::after');
      return {
        property: style.transitionProperty,
        duration: Number.parseFloat(style.transitionDuration),
      };
    });

    if (motion === MOTION_BODY_STATE.full) {
      expect({ head, scan, line: line.property }).toEqual({
        head: 'wm-head',
        scan: 'wm-scan',
        line: 'transform',
      });
      expect(line.duration).toBeGreaterThan(0);
    } else {
      expect(head).toBe('none');
      expect(scan).toBe('none');
      expect(line.duration).toBe(0);
    }
  });
}
