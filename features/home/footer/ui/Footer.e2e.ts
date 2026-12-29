import { footerSectionIds } from '@/content/footer';
import {
  FRAME_DEADLINE_MS,
  horizontalOverflow,
  VIEWPORTS,
  WIDTH,
} from '@/tests/e2e/_helpers/geometry';
import { gotoHydrated } from '@/tests/e2e/_helpers/hydration';
import { withContext } from '@/tests/e2e/_helpers/manual-context';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const ONE_COMMAND = '1';
const DOCUMENT_SENTINEL = '__footerRebootSentinel';
const DESKTOP_SCALE = 1;
const SECTIONS_SEEN_TIMEOUT_MS = 90_000;
const ACTIVE_UPTIME = /^(?!00:00:00$)\d{2,}:\d{2}:\d{2}$/;
const READING_BAND_MARGIN = 0.4;
const OBSERVER_DELIVERY_FRAMES = 2;
const SCROLL_ATTEMPTS = 5;
const MOBILE_HERO_SELECTOR = '[data-testid="hero-mobile"]';
const FOLDED_PHONE_FOOTER_HEIGHT_PX = 1615;
const FOLDED_PHONE_FOOTER_TOLERANCE_PX = 45;

async function loadFooter(page: import('@playwright/test').Page) {
  await freezeMotion(page);
  await gotoSettled(page, '/');
  await scrollToCenter(page.locator('footer'));
  await expect(
    page.locator('footer').getByRole('link', { name: 'press R to reboot, back to top' }),
  ).toBeVisible();
}

test.describe('Footer', () => {
  test('renders the site tree and working anchor links without JavaScript', async ({
    browser,
    baseURL,
  }) => {
    if (!baseURL) throw new Error('Footer e2e requires the configured baseURL.');
    await withContext(
      browser,
      {
        javaScriptEnabled: false,
        baseURL,
        viewport: VIEWPORTS.DESKTOP,
        isMobile: false,
        hasTouch: false,
      },
      async (context) => {
        const page = await context.newPage();
        await page.goto('/');
        const tree = page.getByRole('navigation', { name: 'Site map' });
        await expect(tree.locator('.sm-groups > li')).toHaveCount(6);
        await tree.getByRole('link', { name: 'Projects', exact: true }).click();
        await expect(page).toHaveURL(/#sec-projects$/);
        await expect(page.locator('#sec-projects')).toBeInViewport();
        await expect(tree.getByRole('link', { name: '30S_SUMMARY', exact: true })).toHaveAttribute(
          'href',
          '/summary',
        );
        await expect(tree.getByRole('link', { name: 'VIEW_CV', exact: true })).toHaveAttribute(
          'href',
          '/cv',
        );
        await expect(tree.getByRole('link', { name: 'Contact', exact: true })).toHaveAttribute(
          'href',
          '#sec-contact',
        );
        await page.setViewportSize({ width: WIDTH.PHONE, height: 812 });
        await expect(tree.getByRole('link', { name: 'Home', exact: true })).toBeHidden();
        await tree.locator('summary', { hasText: './whoami/' }).click();
        await tree.getByRole('link', { name: 'Home', exact: true }).click();
        await expect(page).toHaveURL(/#main-content$/);
        await expect(page.getByTestId('hero-mobile')).toBeInViewport();
      },
    );
  });

  test('reboots in place, focuses the top heading and preserves command totals', async ({
    page,
  }) => {
    await freezeMotion(page);
    await gotoHydrated(page, '/', '[data-testid="shell-form"]');
    const input = page.getByRole('textbox', { name: 'shell command', exact: true });
    const commands = page.locator('[data-sess="commands"]');
    await input.fill('help');
    await input.press('Enter');
    await expect(commands).toHaveText(ONE_COMMAND);
    await scrollToCenter(page.locator('footer'));
    await page.evaluate((key) => {
      (window as unknown as Record<string, boolean>)[key] = true;
    }, DOCUMENT_SENTINEL);
    await page.getByRole('link', { name: 'press R to reboot, back to top' }).click();
    await expect(page.locator('[data-testid="hero-name"]:visible')).toBeFocused();
    await expect(page.locator('[data-testid="footer-reboot-status"]')).toHaveText(/rebooted/i);
    expect(
      await page.evaluate(
        (key) => (window as unknown as Record<string, boolean>)[key],
        DOCUMENT_SENTINEL,
      ),
      'the reboot keeps the document: a reload would drop the sentinel set before the click',
    ).toBe(true);
    await expect(commands).toHaveText(ONE_COMMAND);
    expect(await page.evaluate(() => scrollY)).toBeLessThan(100);
  });

  test('R ignores editable targets and modifier keys, then reboots from the footer', async ({
    page,
  }) => {
    await loadFooter(page);
    const status = page.locator('[data-testid="footer-reboot-status"]');
    const input = page.getByRole('textbox', { name: 'shell command', exact: true });
    await input.fill('');
    await input.press('r');
    await expect(input).toHaveValue('r');
    await expect(input).toBeFocused();
    await expect(status).toBeEmpty();
    await page.getByRole('link', { name: 'press R to reboot, back to top' }).focus();
    for (const key of ['Shift+r', 'Alt+r', 'Control+Alt+r', 'Meta+Alt+r']) {
      await page.keyboard.press(key);
      await expect(status).toBeEmpty();
    }
    await page.keyboard.press('r');
    await expect(page.locator('[data-testid="hero-name"]:visible')).toBeFocused();
    await expect(status).toHaveText(/rebooted/i);
  });

  test('every netstat endpoint is a link to its destination and the R key has a 44px target', async ({
    page,
  }) => {
    await loadFooter(page);
    const netstat = page.locator('.footer-netstat');
    const rows = await netstat.locator('tbody tr').allTextContents();
    expect(rows).toHaveLength(4);
    const endpoints = netstat.locator('tbody tr td:last-child a');
    await expect(endpoints).toHaveCount(4);
    const hrefs = await endpoints.evaluateAll((links) =>
      links.map((link) => link.getAttribute('href')),
    );
    expect(hrefs).toEqual([
      'https://github.com/erikunha',
      'https://www.linkedin.com/in/erikunha/',
      'https://www.erikunha.dev',
      '/design-system',
    ]);
    for (const glyph of await endpoints.locator('.footer-link-glyph').all()) {
      await expect(glyph).toHaveText('↗');
    }
    await expect(
      page.getByRole('button', { name: 'Copy netstat rows' }),
      'the netstat table links out, it does not copy',
    ).toHaveCount(0);
    const size = await page.locator('.footer-reboot kbd').evaluate((element) => {
      const style = getComputedStyle(element);
      return { width: Number.parseFloat(style.width), height: Number.parseFloat(style.height) };
    });
    expect(size.width).toBeGreaterThanOrEqual(44);
    expect(size.height).toBeGreaterThanOrEqual(44);
  });

  test('mobile footer keeps its measured height with the folded site map and netstat on one line', async ({
    browser,
  }) => {
    for (const width of [WIDTH.PHONE, WIDTH.DESKTOP]) {
      const isPhone = width === WIDTH.PHONE;
      await withContext(
        browser,
        {
          viewport: { width, height: isPhone ? 844 : 720 },
          hasTouch: isPhone,
          isMobile: isPhone,
        },
        async (context) => {
          const page = await context.newPage();
          await loadFooter(page);
          await page.evaluate(() => document.fonts.ready);
          if (width === WIDTH.PHONE) {
            const footer = await page.locator('footer').boundingBox();
            expect(footer?.height).toBeGreaterThanOrEqual(
              FOLDED_PHONE_FOOTER_HEIGHT_PX - FOLDED_PHONE_FOOTER_TOLERANCE_PX,
            );
            expect(footer?.height).toBeLessThanOrEqual(
              FOLDED_PHONE_FOOTER_HEIGHT_PX + FOLDED_PHONE_FOOTER_TOLERANCE_PX,
            );
          }
          const cells = page.locator('.footer-netstat :is(th, td)');
          for (const cell of await cells.all()) {
            const metrics = await cell.evaluate((element) => {
              const range = document.createRange();
              let lines = 0;
              let labelTop = 0;
              const walk = (node: Node) => {
                for (const child of node.childNodes) {
                  if (child.nodeType === Node.ELEMENT_NODE) {
                    if ((child as Element).getAttribute('aria-hidden') === 'true') continue;
                    walk(child);
                  } else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
                    range.selectNodeContents(child);
                    const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
                    lines += rects.length;
                    if (lines === 1) labelTop = rects[0]?.top ?? 0;
                  }
                }
              };
              walk(element);
              const glyph = element.querySelector('.footer-link-glyph');
              const glyphTop = glyph ? glyph.getBoundingClientRect().top : labelTop;
              return {
                lines,
                width: element.clientWidth,
                contentWidth: element.scrollWidth,
                glyphOffset: Math.abs(glyphTop - labelTop),
              };
            });
            expect(metrics.lines).toBe(1);
            expect(metrics.contentWidth).toBeLessThanOrEqual(metrics.width);
            expect(metrics.glyphOffset).toBeLessThan(2);
          }
        },
      );
    }
  });

  test('netstat endpoints wrap instead of clipping at 320px', async ({ page }) => {
    await page.setViewportSize({ width: WIDTH.PHONE_NARROW, height: 800 });
    await loadFooter(page);
    for (const cell of await page.locator('.footer-netstat td:last-child').all()) {
      const fit = await cell.evaluate((element) => element.scrollWidth <= element.clientWidth);
      expect(fit).toBe(true);
    }
  });

  const expectedColumns: Record<number, number> = { [WIDTH.DESKTOP]: 6, [WIDTH.TABLET]: 3 };
  for (const width of [WIDTH.DESKTOP, WIDTH.TABLET, WIDTH.PHONE, WIDTH.PHONE_NARROW]) {
    test(`site map follows the type scale and column layout at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 });
      await loadFooter(page);
      const tree = page.getByRole('navigation', { name: 'Site map' });
      const scale = await page.evaluate(() => {
        const probe = document.createElement('span');
        const read = (token: string) => {
          probe.style.fontSize = `var(${token})`;
          document.body.append(probe);
          const size = Number.parseFloat(getComputedStyle(probe).fontSize);
          probe.remove();
          return size;
        };
        return {
          body: read('--text-body'),
          base: read('--text-base'),
          title: read('--text-section-title'),
        };
      });
      for (const id of ['session', 'netstat', 'tree']) {
        await expect(page.locator(`#footer-${id}-title`)).toHaveCSS(
          'font-size',
          `${scale.title}px`,
        );
      }
      const phone = expectedColumns[width] === undefined;
      const heading = phone
        ? tree.locator('.sm-fold-head').first()
        : tree.locator('.sm-title').first();
      await expect(heading).toBeVisible();
      await expect(heading).toHaveCSS('font-size', `${scale.body}px`);
      await expect(heading).toHaveCSS('font-weight', '700');
      if (phone) {
        await expect(tree.locator('.sm-groups')).toBeHidden();
        await tree.locator('.sm-fold-head', { hasText: './measured/' }).click();
        await page.mouse.move(0, 0);
      } else {
        await expect(tree.locator('.sm-folds')).toBeHidden();
        const columns = await tree
          .locator('.sm-groups')
          .evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);
        expect(columns).toBe(expectedColumns[width]);
      }
      const links = await tree.getByRole('link').all();
      expect(links.length, 'the visible links are one layout, never both').toBe(phone ? 2 : 15);
      for (const link of links) {
        await expect(link).toHaveCSS('font-size', `${scale.body}px`);
        await expect(link).toHaveCSS('color', 'rgb(230, 255, 230)');
        const box = await link.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(
          box?.height,
          `${await link.textContent()} stays on one line at ${width}`,
        ).toBeLessThanOrEqual(44);
        const fits = await link.evaluate((element) => element.scrollWidth <= element.clientWidth);
        expect(fits, `${await link.textContent()} must not overflow at ${width}`).toBe(true);
      }
      const edges = await page.evaluate(() => {
        const left = (selector: string) => {
          const element = document.querySelector(selector);
          if (!element) return Number.NaN;
          return (
            element.getBoundingClientRect().left +
            Number.parseFloat(getComputedStyle(element).paddingLeft)
          );
        };
        return {
          tree: left('#footer-tree-title'),
          netstat: left('#footer-netstat-title'),
          session: left('#footer-session-title'),
          content: Math.min(
            ...[...document.querySelectorAll('.sm-dir')]
              .map((element) => element.getBoundingClientRect())
              .filter((rect) => rect.width > 0)
              .map((rect) => rect.left),
          ),
        };
      });
      expect(edges.tree).toBeCloseTo(edges.session, 0);
      expect(edges.content, 'the tree starts at the card title edge').toBeCloseTo(edges.tree, 0);
      if (width < WIDTH.LAPTOP_COMPACT) expect(edges.tree).toBeCloseTo(edges.netstat, 0);
      expect(await horizontalOverflow(page)).toEqual([]);
    });
  }

  test('the phone site map is an exclusive accordion that opens on ./work/', async ({ page }) => {
    await page.setViewportSize({ width: WIDTH.PHONE, height: 812 });
    await loadFooter(page);
    const tree = page.getByRole('navigation', { name: 'Site map' });
    const heads = tree.locator('.sm-fold-head');
    await expect(heads).toHaveText([
      /\.\/whoami\/\s*2 files/,
      /\.\/work\/\s*3 files/,
      /\.\/measured\/\s*2 files/,
      /\.\/off_hours\/\s*2 files/,
      /\.\/contact\/\s*1 file/,
      /\.\/pages\/\s*5 files/,
    ]);
    await expect(tree.getByRole('link')).toHaveText(['Projects', 'GitHub', 'Career']);
    await heads.filter({ hasText: './pages/' }).click();
    await expect(tree.getByRole('link')).toHaveText([
      '30S_SUMMARY',
      'DESIGN_SYSTEM',
      'LINK_IN_BIO',
      'VIEW_CV',
      'PRIVACY',
    ]);
    await heads.filter({ hasText: './pages/' }).press('Enter');
    await expect(tree.getByRole('link')).toHaveCount(0);
    for (const head of await heads.all()) {
      const box = await head.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
  });

  for (const [width, height, isMobile] of [
    [WIDTH.PHONE, 844, true],
    [WIDTH.DESKTOP, 800, false],
  ] as const) {
    test(`sections seen reaches every section after scrolling, even sections taller than the screen, at ${width}px`, async ({
      browser,
    }) => {
      test.setTimeout(SECTIONS_SEEN_TIMEOUT_MS);
      await withContext(
        browser,
        {
          viewport: { width, height },
          isMobile,
          hasTouch: isMobile,
          ...(isMobile ? {} : { deviceScaleFactor: DESKTOP_SCALE }),
        },
        async (context) => {
          const page = await context.newPage();
          await gotoSettled(page, '/');
          if (!isMobile) {
            expect(await page.evaluate(() => window.devicePixelRatio)).toBe(DESKTOP_SCALE);
          }
          await expect(
            page.locator('[data-sess="uptime"]'),
            'the footer session uptime advances after its client effect starts',
          ).toHaveText(ACTIVE_UPTIME, { timeout: SECTIONS_SEEN_TIMEOUT_MS });
          await expect(
            page.locator('[data-sess="seen"]'),
            'the counter observes the hero before the first scroll, so it must be live',
          ).not.toHaveText('0');
          const unreached = await page.evaluate(
            async ({ ids, mobileHero, band, frames, attempts, frameDeadlineMs }) => {
              const nextFrame = () =>
                new Promise<void>((resolve, reject) => {
                  const deadline = setTimeout(() => {
                    reject(
                      new Error(
                        `the observer delivery frame after a section scroll did not arrive within ${frameDeadlineMs}ms`,
                      ),
                    );
                  }, frameDeadlineMs);
                  requestAnimationFrame(() => {
                    clearTimeout(deadline);
                    resolve();
                  });
                });
              const targets = [
                ...ids.map((id) => document.getElementById(id)),
                document.querySelector(mobileHero),
              ]
                .filter((element): element is Element => element !== null)
                .filter((element) => element.getBoundingClientRect().height > 0);
              const misses: string[] = [];
              for (const target of targets) {
                let reached = false;
                for (let attempt = 0; attempt < attempts && !reached; attempt++) {
                  const top = target.getBoundingClientRect().top + window.scrollY;
                  window.scrollTo({ top: top - window.innerHeight / 2, behavior: 'instant' });
                  for (let frame = 0; frame < frames; frame++) await nextFrame();
                  const box = target.getBoundingClientRect();
                  reached =
                    box.height > 0 &&
                    box.top < window.innerHeight * (1 - band) &&
                    box.bottom > window.innerHeight * band;
                }
                if (!reached) misses.push(target.id || mobileHero);
              }
              return misses;
            },
            {
              ids: footerSectionIds,
              mobileHero: MOBILE_HERO_SELECTOR,
              band: READING_BAND_MARGIN,
              frames: OBSERVER_DELIVERY_FRAMES,
              attempts: SCROLL_ATTEMPTS,
              frameDeadlineMs: FRAME_DEADLINE_MS,
            },
          );
          expect(
            unreached,
            `${width}px: every observed section scrolls into the reading band`,
          ).toEqual([]);
          await expect(
            page.locator('[data-sess="seen"]'),
            `${width}px: each section was brought to the middle of the viewport and the page waited for the observer to deliver, so a section missing here is a counter bug and not a scroll that outran the observer`,
          ).toHaveText(String(footerSectionIds.length));
        },
      );
    });
  }

  test('tree links keep 44px touch targets under a coarse pointer', async ({ browser }) => {
    await withContext(
      browser,
      {
        viewport: VIEWPORTS.PHONE,
        hasTouch: true,
        isMobile: true,
      },
      async (context) => {
        const page = await context.newPage();
        await loadFooter(page);
        expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
        const tree = page.getByRole('navigation', { name: 'Site map' });
        let checked = 0;
        for (const head of await tree.locator('.sm-fold-head').all()) {
          const headBox = await head.boundingBox();
          expect(headBox?.height).toBeGreaterThanOrEqual(44);
          const open = await head.evaluate(
            (element) => element.parentElement?.hasAttribute('open') ?? false,
          );
          if (!open) await head.tap();
          for (const link of await tree.getByRole('link').all()) {
            const box = await link.boundingBox();
            expect(box?.height).toBeGreaterThanOrEqual(44);
            checked += 1;
          }
        }
        expect(checked).toBe(15);
      },
    );
  });
});
