import { PHONE_PAIR_WIDTHS } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

for (const width of [...PHONE_PAIR_WIDTHS, 375]) {
  test(`hero context items wrap inside the hero at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await gotoSettled(page, '/');
    const overflow = await page.$$eval('.hero-mobile .hero-context-item', (nodes) =>
      nodes
        .map((node) => {
          const hero = node.closest('.hero-frame') as HTMLElement;
          return {
            label: (node.textContent ?? '').trim(),
            right: Math.round(node.getBoundingClientRect().right),
            limit: Math.round(hero.getBoundingClientRect().right),
          };
        })
        .filter((item) => item.right > item.limit),
    );
    expect(overflow).toEqual([]);
  });
}
