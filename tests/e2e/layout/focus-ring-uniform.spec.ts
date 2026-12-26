import { settleFrames, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const SIGNAL_RGB = 'rgb(0, 255, 65)';
const RING_WIDTH_PX = 2;
const RING_OFFSETS_PX = [2, -2];
const MAX_TABS = 140;
const MIN_TARGETS = 8;
const NOT_FOUND_MIN_TARGETS = 1;
const SETTLE_FRAMES = 2;
const ROUTES = [
  ...['/', '/links', '/design-system'].map((route) => ({ route, minTargets: MIN_TARGETS })),
  ...PUBLIC_ROUTES.notFound.map((route) => ({ route, minTargets: NOT_FOUND_MIN_TARGETS })),
];
const VIEWPORTS = [
  { name: 'desktop', width: WIDTH.DESKTOP, height: 720 },
  { name: 'phone', width: WIDTH.PHONE, height: 844 },
];
const OWN_INDICATOR = new Set(['shell-input']);

interface Focused {
  label: string;
  className: string;
  style: string;
  width: number;
  offset: number;
  color: string;
}

async function readFocused(page: Page): Promise<Focused | null> {
  return page.evaluate(() => {
    const node = document.activeElement;
    if (!node || node === document.body || node === document.documentElement) return null;
    const style = getComputedStyle(node);
    return {
      label: `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}`,
      className: typeof node.className === 'string' ? node.className : '',
      style: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
      offset: Number.parseFloat(style.outlineOffset),
      color: style.outlineColor,
    };
  });
}

for (const viewport of VIEWPORTS) {
  for (const { route, minTargets } of ROUTES) {
    test(`every control the keyboard reaches on ${route} shows the one site focus ring at ${viewport.name}`, async ({
      page,
    }) => {
      await installMockBackend(page, { log: 'accept', forget: 'happy' });
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await gotoSettled(page, route);
      await settleFrames(page, SETTLE_FRAMES, 'the frames before the first Tab');

      const seen = new Set<string>();
      const offenders: string[] = [];
      for (let step = 0; step < MAX_TABS; step++) {
        await page.keyboard.press('Tab');
        const focused = await readFocused(page);
        if (!focused) break;
        const key = `${focused.label}.${focused.className}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const ownIndicator = focused.className.split(/\s+/).some((name) => OWN_INDICATOR.has(name));
        if (ownIndicator) continue;
        const onRing =
          focused.style === 'solid' &&
          focused.width === RING_WIDTH_PX &&
          focused.color === SIGNAL_RGB &&
          RING_OFFSETS_PX.includes(focused.offset);
        if (!onRing) {
          offenders.push(
            `${key}: ${focused.style} ${focused.width}px ${focused.color} offset ${focused.offset}px`,
          );
        }
      }
      expect(seen.size, 'the tab walk reached too few controls to prove anything').toBeGreaterThan(
        minTargets,
      );
      expect(
        offenders,
        'a control draws its own focus ring instead of the shared --focus-ring token (2px solid signal, offset 2px, or -2px inset)',
      ).toEqual([]);
    });
  }
}
