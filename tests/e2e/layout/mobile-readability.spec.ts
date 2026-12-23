import { VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { DOCK_MENU, gotoHydrated } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { revealDeferredContent } from '@/tests/e2e/_helpers/snapshot';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';
import { revealToTop } from '@/tests/e2e/_helpers/to-top';

const PHONE = { width: WIDTH.PHONE_COMPACT, height: 812 } as const;
const PHONES = [VIEWPORTS.PHONE_NARROW, PHONE, VIEWPORTS.PHONE] as const;
const READABLE_FLOOR_PX = 13;
const BODY_COPY_PX = 14;
const EDGE_TOLERANCE_PX = 1;
const SCROLLED_PX = 1200;
const OPAQUE = 1;
const TYPE_FLOOR_ROUTES = ['/', '/pt', '/links', '/design-system', '/cv', '/summary'] as const;

test.describe(`mobile type floor at ${PHONE.width}px`, () => {
  for (const route of TYPE_FLOOR_ROUTES) {
    test(`no visible text on ${route} is smaller than ${READABLE_FLOOR_PX}px`, async ({ page }) => {
      await page.setViewportSize(PHONE);
      await gotoSettled(page, route);
      await revealDeferredContent(page);
      const { offenders, measured } = await page.evaluate((floor) => {
        const found: string[] = [];
        let count = 0;
        for (const el of document.querySelectorAll<HTMLElement>('body *')) {
          if (!el.checkVisibility({ checkVisibilityCSS: true })) continue;
          const box = el.getBoundingClientRect();
          if (box.width <= 1 || box.height <= 1) continue;
          const ownText = [...el.childNodes].some(
            (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '',
          );
          if (!ownText) continue;
          count += 1;
          const size = Number.parseFloat(getComputedStyle(el).fontSize);
          if (size < floor) found.push(`${el.tagName.toLowerCase()}.${el.className} ${size}px`);
        }
        return { offenders: found, measured: count };
      }, READABLE_FLOOR_PX);
      expect(measured, 'the scan found no text to measure').toBeGreaterThan(0);
      expect(offenders, 'phone text below 13px is unreadable at arm length').toEqual([]);
    });
  }

  test(`project descriptions read at ${BODY_COPY_PX}px on a phone`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await gotoSettled(page, '/');
    const sizes = await page
      .locator('.project-desc')
      .evaluateAll((nodes) =>
        nodes.map((node) => Number.parseFloat(getComputedStyle(node).fontSize)),
      );
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(BODY_COPY_PX);
  });
});

test.describe('the back-to-top button floats above the dock', () => {
  for (const viewport of PHONES) {
    test(`at ${viewport.width}px its bottom edge sits one inset above the dock and nothing shows through`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await freezeMotion(page);
      await page.goto('/');
      await page.evaluate((top) => window.scrollTo(0, top), SCROLLED_PX);
      await revealToTop(page);
      const seat = await page.evaluate(() => {
        const btn = document.querySelector('.to-top-btn') as HTMLElement;
        const dock = document.querySelector('.dock') as HTMLElement;
        const background = getComputedStyle(btn).backgroundColor;
        const legacy = /^rgba\([^)]*,\s*([\d.]+)\s*\)$/.exec(background);
        const slashed = /\/\s*([\d.]+)\s*\)$/.exec(background);
        const written = legacy?.[1] ?? slashed?.[1];
        const alpha = written === undefined ? 1 : Number.parseFloat(written);
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--to-top-inset)';
        document.body.append(probe);
        const inset = probe.getBoundingClientRect().height;
        probe.remove();
        return {
          gap: dock.getBoundingClientRect().top - btn.getBoundingClientRect().bottom,
          inset,
          alpha,
        };
      });
      expect(
        Math.abs(seat.gap - seat.inset),
        'the button floats one inset above the dock, not seated on it',
      ).toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
      expect(seat.alpha, 'the button is chrome: content must not show through it').toBe(OPAQUE);
    });
  }

  test('the last content of a page clears the button at the end of the scroll', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await freezeMotion(page);
    await gotoSettled(page, '/design-system');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const overlap = await page.evaluate(() => {
      const btn = (document.querySelector('.to-top-btn') as HTMLElement).getBoundingClientRect();
      const main = document.querySelector('main') as HTMLElement;
      const last = [...main.querySelectorAll<HTMLElement>('*')]
        .filter((el) => el.checkVisibility() && el.getBoundingClientRect().height > 0)
        .reduce((low, el) =>
          el.getBoundingClientRect().bottom > low.getBoundingClientRect().bottom ? el : low,
        );
      return btn.top - last.getBoundingClientRect().bottom;
    });
    expect(overlap, 'the page ends under the floating button').toBeGreaterThanOrEqual(0);
  });
});

test.describe('the drawer leads with the MOTION switch', () => {
  test(`at ${PHONE.width}px MOTION is the first row under the drawer head, on the first screen`, async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await gotoHydrated(page, '/', DOCK_MENU);
    await page
      .getByRole('navigation', { name: 'primary' })
      .getByRole('button', { name: /^MENU/ })
      .click();
    const drawer = page.getByRole('dialog', { name: 'Section menu' });
    const motion = drawer.locator('.menu-motion');
    await expect(motion).toBeInViewport({ ratio: 1 });
    const order = await drawer.evaluate((panel) => {
      const toggle = panel.querySelector('.menu-motion') as HTMLElement;
      const nav = panel.querySelector('#section-nav') as HTMLElement;
      return toggle.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING;
    });
    expect(order, 'MOTION must come before the section list').toBeTruthy();
  });
});

test.describe('the mobile hero', () => {
  for (const viewport of PHONES) {
    test(`at ${viewport.width}px the name carries no separator when the boot log is hidden`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      const state = await page.evaluate(() => {
        const hero = document.querySelector('[data-testid="hero-mobile"]') as HTMLElement;
        const boot = hero.querySelector('.hero-boot-mobile') as HTMLElement;
        const name = hero.querySelector('.hero-identity') as HTMLElement;
        const style = getComputedStyle(name);
        return {
          bootShown: boot.checkVisibility(),
          border: Number.parseFloat(style.borderTopWidth),
          space: Number.parseFloat(style.marginTop) + Number.parseFloat(style.paddingTop),
        };
      });
      if (state.bootShown) {
        expect(state.border, 'the separator divides the boot log from the name').toBeGreaterThan(0);
      } else {
        expect(state.border + state.space, 'an empty strip sits where the boot log was').toBe(0);
      }
    });
  }
});

test.describe('design-system ON THIS PAGE', () => {
  test(`at ${PHONE.width}px every entry is a link to a heading on the page`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await gotoSettled(page, '/design-system');
    const toc = page.getByRole('navigation', { name: 'On this page', exact: true });
    const entries = await toc.locator('li').evaluateAll((items) =>
      items.map((item) => {
        const link = item.querySelector('a');
        const target = link ? document.querySelector(link.getAttribute('href') ?? '') : null;
        const style = link ? getComputedStyle(link) : null;
        return {
          text: item.textContent?.trim(),
          linked: Boolean(link && target),
          underlined: style?.textDecorationLine.includes('underline') ?? false,
        };
      }),
    );
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.linked, `${entry.text} must link to its heading`).toBe(true);
      expect(entry.underlined, `${entry.text} must read as a link, not a label`).toBe(true);
    }
  });
});

test.describe('project cards at desktop width', () => {
  test(`at ${VIEWPORTS.DESKTOP.width}px the cards in a row share one height`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.DESKTOP);
    await gotoSettled(page, '/');
    const rows = await page.locator('.project-card').evaluateAll((cards) => {
      const byTop = new Map<number, number[]>();
      for (const card of cards) {
        const box = card.getBoundingClientRect();
        const top = Math.round(box.top + window.scrollY);
        byTop.set(top, [...(byTop.get(top) ?? []), Math.round(box.height)]);
      }
      return [...byTop.values()];
    });
    expect(rows.length).toBeGreaterThan(1);
    for (const heights of rows) expect(new Set(heights).size, `row heights ${heights}`).toBe(1);
  });

  test(`at ${VIEWPORTS.DESKTOP.width}px a wrapped stat value keeps its lines left-aligned`, async ({
    page,
  }) => {
    await page.setViewportSize(VIEWPORTS.DESKTOP);
    await gotoSettled(page, '/');
    await revealDeferredContent(page);
    const { ragged, wrapped } = await page.locator('.project-stats dd').evaluateAll((values) => {
      const lefts = values.map((value) => {
        const range = document.createRange();
        range.selectNodeContents(value);
        const lines = new Map<number, number>();
        for (const rect of range.getClientRects()) {
          const top = Math.round(rect.top);
          lines.set(top, Math.min(lines.get(top) ?? rect.left, rect.left));
        }
        return { text: value.textContent, lefts: [...lines.values()].map(Math.round) };
      });
      const multiLine = lefts.filter((value) => value.lefts.length > 1);
      return {
        wrapped: multiLine.length,
        ragged: multiLine.filter((value) => new Set(value.lefts).size > 1).map((v) => v.text),
      };
    });
    expect(
      wrapped,
      'no stat value wraps here, so the alignment was never measured',
    ).toBeGreaterThan(0);
    expect(ragged, 'wrapped values start every line at the same edge').toEqual([]);
  });
});
