import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { trackPendingRequests } from '@/tests/e2e/_helpers/pending-requests';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Locator, type Page, test } from '@/tests/e2e/_helpers/test';

const TYPED_LINK = '.measured-heading a:has([data-type-reveal])';
const TYPED_LINK_COUNT = 2;
const UNDERLINED_SHARE = 0.6;
const CHANGED_CHANNEL_STEP = 32;
const MAX_UNDERLINE_ROWS = 4;

test.use({ viewport: VIEWPORTS.DESKTOP });

async function changedRows(page: Page, link: Locator, act: () => Promise<void>): Promise<number> {
  const clip = await link.boundingBox();
  const typed = await link.locator('[data-type-reveal]').boundingBox();
  if (!clip || !typed) throw new Error('the typed link has no box');
  const shoot = async () =>
    (await page.screenshot({ clip, animations: 'disabled', scale: 'css' })).toString('base64');

  await page.mouse.move(0, 0);
  const before = await shoot();
  await act();
  const after = await shoot();

  return page.evaluate(
    async ({ shots, from, width, share, step }) => {
      const [idle, active] = await Promise.all(
        shots.map(async (shot) => {
          const bytes = Uint8Array.from(atob(shot), (char) => char.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
          const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
          context?.drawImage(bitmap, 0, 0);
          return context?.getImageData(0, 0, bitmap.width, bitmap.height);
        }),
      );
      if (!idle || !active) throw new Error('a screenshot could not be read');
      const first = Math.round(from);
      const last = Math.min(idle.width, Math.round(from + width));
      let rows = 0;
      for (let y = 0; y < idle.height; y += 1) {
        let changed = 0;
        for (let x = first; x < last; x += 1) {
          const at = (y * idle.width + x) * 4;
          const differs = [0, 1, 2].some(
            (channel) =>
              Math.abs((idle.data[at + channel] ?? 0) - (active.data[at + channel] ?? 0)) > step,
          );
          if (differs) changed += 1;
        }
        if (changed > (last - first) * share) rows += 1;
      }
      return rows;
    },
    {
      shots: [before, after],
      from: typed.x - clip.x,
      width: typed.width,
      share: UNDERLINED_SHARE,
      step: CHANGED_CHANNEL_STEP,
    },
  );
}

const CUES = [
  { cue: 'hover', show: (_page: Page, link: Locator) => link.hover() },
  {
    cue: 'keyboard focus',
    show: async (page: Page, link: Locator) => {
      const webkit = page.context().browser()?.browserType().name() === 'webkit';
      await link.focus();
      await page.keyboard.press(webkit ? 'Alt+Shift+Tab' : 'Shift+Tab');
      await page.keyboard.press(webkit ? 'Alt+Tab' : 'Tab');
      await expect(link).toBeFocused();
    },
  },
] as const;

for (const motion of ['on', 'off'] as const) {
  for (const { cue, show } of CUES) {
    test(`a typed link title is underlined on ${cue} with motion ${motion}`, async ({ page }) => {
      if (motion === 'off') await freezeMotion(page);
      const requests = trackPendingRequests(page);
      await gotoSettled(page, '/');
      await page.waitForFunction(() =>
        document.documentElement.classList.contains('type-reveal-ready'),
      );
      const links = page.locator(TYPED_LINK);
      await expect(links).toHaveCount(TYPED_LINK_COUNT);

      for (const link of await links.all()) {
        await link.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await expect(link.locator('[data-type-reveal]')).toHaveClass(/is-typed/);
        await requests.answered();

        const rows = await changedRows(page, link, () => show(page, link));

        expect(rows, 'rows of the underline painted under the title').toBeGreaterThan(0);
        expect(rows, 'only the underline changes').toBeLessThanOrEqual(MAX_UNDERLINE_ROWS);
      }
    });
  }
}
