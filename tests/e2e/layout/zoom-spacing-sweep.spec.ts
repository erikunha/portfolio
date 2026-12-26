import { DS_NAV_GROUPS } from '@/app/(en)/design-system/_components/ds-nav';
import { SITE_LOCALE } from '@/content/site-locale';
import {
  horizontalOverflow,
  VIEWPORTS,
  waitForFocusedToSettle,
} from '@/tests/e2e/_helpers/geometry';
import { MENU_TRIGGER } from '@/tests/e2e/_helpers/hydration';
import { injectCss, TEXT_SPACING_STYLE } from '@/tests/e2e/_helpers/inject-css';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { askShell, openShell } from '@/tests/e2e/_helpers/shell';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';
import { renderEverything } from '@/tests/e2e/_helpers/words';

const ZOOM_VIEWPORTS = [VIEWPORTS.ZOOM_200_SMALL, VIEWPORTS.ZOOM_200];
const SWEPT_ROUTES = Object.values(PUBLIC_ROUTES).flat();
const CONTROL_ROUTE = PUBLIC_ROUTES.home[0];
const DESIGN_SYSTEM_ROUTES = DS_NAV_GROUPS.flatMap(({ links }) => links.map(({ href }) => href));
const MAX_TAB_STOPS = 300;
const REPORTED_TEXT_CHARS = 40;
const WIDE_BLOCK_CSS = 'main::after { content: ""; display: block; width: 2000px; height: 1px; }';
const COVER_CSS =
  'body::after { content: ""; position: fixed; inset: 0 0 auto 0; height: 100vh; z-index: 2147483647; background: black; }';
const CUT_CSS =
  'main p, h2, h3, li { white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }';
const CUT_TOLERANCE_PX = 1;
const QUESTION = 'are you there?';
const ANSWERED_HOMES = [
  { path: PUBLIC_ROUTES.home[0], locale: SITE_LOCALE.en },
  { path: PUBLIC_ROUTES.home[1], locale: SITE_LOCALE.pt },
] as const;
const CUT_ON_PURPOSE = [
  { selector: '.sr-only', reason: 'text for screen readers that is never drawn' },
  {
    selector: '.footer-netstat thead',
    reason: 'column names kept for screen readers where the table stacks into cards',
  },
  {
    selector: '.career-graph, .career-graph-gap',
    reason: 'a drawn branch line, longer than any row and cut at the row height',
  },
  {
    selector: 'body:not([data-motion="reduce"]) .links-ticker-track',
    reason: 'a moving ticker; with MOTION off it wraps, which its own test reads',
  },
  {
    selector: '.links-watch-desc',
    reason: 'a four line preview of a video description that the video page shows in full',
  },
] as const;

async function cutText(page: Page): Promise<string[]> {
  return page.evaluate(
    ([allowed, tolerance, textChars]) => {
      type Span = { start: number; end: number };
      const clips = (overflow: string) => overflow === 'hidden' || overflow === 'clip';
      const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll';
      const outside = (text: Span, box: Span) =>
        text.start < box.start - tolerance || text.end > box.end + tolerance;
      const clamp = (text: Span, box: Span) => ({
        start: Math.min(Math.max(text.start, box.start), box.end),
        end: Math.max(Math.min(text.end, box.end), box.start),
      });
      const isCut = (owner: Element, rect: DOMRect) => {
        let x = { start: rect.left, end: rect.right };
        let y = { start: rect.top, end: rect.bottom };
        let position = 'static';
        for (let box: Element | null = owner; box; box = box.parentElement) {
          if (box === document.body || box === document.documentElement) break;
          const style = getComputedStyle(box);
          const escaped =
            (position === 'absolute' && style.position === 'static') || position === 'fixed';
          if (escaped && style.transform === 'none') continue;
          position = style.position;
          const bounds = box.getBoundingClientRect();
          const left = bounds.left + box.clientLeft;
          const top = bounds.top + box.clientTop;
          const inner = {
            x: { start: left, end: left + box.clientWidth },
            y: { start: top, end: top + box.clientHeight },
          };
          if (box.clientWidth === 0 && box.clientHeight === 0) continue;
          if (clips(style.overflowX) && outside(x, inner.x)) return true;
          if (clips(style.overflowY) && outside(y, inner.y)) return true;
          if (scrolls(style.overflowX)) x = clamp(x, inner.x);
          if (scrolls(style.overflowY)) y = clamp(y, inner.y);
        }
        return outside(x, { start: 0, end: document.documentElement.clientWidth });
      };

      const found = new Set<string>();
      const range = document.createRange();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const owner = node.parentElement;
        if (!owner || !node.textContent?.trim()) continue;
        if (!owner.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        if (allowed.some((selector) => owner.closest(selector))) continue;
        range.selectNodeContents(node);
        if (![...range.getClientRects()].some((rect) => isCut(owner, rect))) continue;
        const classes = [...owner.classList].map((name) => `.${name}`).join('');
        found.add(`${owner.localName}${classes} "${node.textContent.trim().slice(0, textChars)}"`);
      }
      return [...found];
    },
    [
      CUT_ON_PURPOSE.map(({ selector }) => selector),
      CUT_TOLERANCE_PX,
      REPORTED_TEXT_CHARS,
    ] as const,
  );
}

async function restartKeyboardWalk(page: Page): Promise<void> {
  await page.evaluate(() => {
    delete (window as unknown as { visitedFocus?: WeakSet<Element> }).visitedFocus;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const start = document.createElement('span');
    start.tabIndex = -1;
    document.body.prepend(start);
    start.focus({ preventScroll: true });
    start.remove();
  });
}

function visitFocused(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const node = document.activeElement;
    const store = window as unknown as { visitedFocus?: WeakSet<Element> };
    store.visitedFocus ??= new WeakSet();
    if (!node || node === document.body || store.visitedFocus.has(node)) return false;
    store.visitedFocus.add(node);
    return true;
  });
}

function coveredFocusLabel(page: Page): Promise<string | null> {
  return page.evaluate((textChars) => {
    const node = document.activeElement as HTMLElement;
    const box = node.getBoundingClientRect();
    const points = [
      [box.left + box.width / 2, box.top + box.height / 2],
      [box.left + 1, box.top + 1],
      [box.right - 1, box.top + 1],
      [box.left + 1, box.bottom - 1],
      [box.right - 1, box.bottom - 1],
    ] as const;
    const uncovered = points.some(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      if (!hit) return false;
      if (node === hit || node.contains(hit)) return true;
      if (hit !== document.body && hit !== document.documentElement && hit.contains(node)) {
        return true;
      }
      return hit.closest('label')?.control === node;
    });
    if (uncovered) return null;
    const text = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim();
    const classes = [...node.classList].map((name) => `.${name}`).join('');
    return `${node.localName}${classes} "${text.slice(0, textChars)}"`;
  }, REPORTED_TEXT_CHARS);
}

function unreachedTargets(page: Page): Promise<string[]> {
  return page.evaluate((textChars) => {
    const { visitedFocus } = window as unknown as { visitedFocus: WeakSet<Element> };
    const reached = (node: HTMLElement) =>
      node instanceof HTMLInputElement && node.type === 'radio' && node.name
        ? [...document.getElementsByName(node.name)].some((peer) => visitedFocus.has(peer))
        : visitedFocus.has(node);
    const candidates = document.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, summary, iframe, [contenteditable], [tabindex]',
    );
    return [...candidates]
      .filter(
        (node) =>
          node.tabIndex >= 0 &&
          !node.matches(':disabled, [type="hidden"]') &&
          !node.closest('[inert]') &&
          node.checkVisibility({ visibilityProperty: true }) &&
          !reached(node),
      )
      .map((node) => {
        const text = (node.getAttribute('aria-label') ?? node.textContent ?? '').trim();
        const classes = [...node.classList].map((name) => `.${name}`).join('');
        return `${node.localName}${classes} "${text.slice(0, textChars)}"`;
      });
  }, REPORTED_TEXT_CHARS);
}

async function walkByKeyboard(
  page: Page,
  enough = Number.POSITIVE_INFINITY,
): Promise<{ covered: string[]; unreached: string[] }> {
  await restartKeyboardWalk(page);
  const tab = page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
  const covered: string[] = [];
  for (let stops = 0; stops < MAX_TAB_STOPS; stops += 1) {
    await page.keyboard.press(tab);
    if (!(await visitFocused(page))) {
      expect(stops, 'the keyboard walk must reach at least one control').toBeGreaterThan(0);
      return { covered, unreached: await unreachedTargets(page) };
    }
    await waitForFocusedToSettle(page);
    const label = await coveredFocusLabel(page);
    if (label) covered.push(label);
    if (covered.length >= enough) return { covered, unreached: [] };
  }
  throw new Error(`the keyboard walk did not end within ${MAX_TAB_STOPS} stops`);
}

async function openRendered(page: Page, route: string): Promise<void> {
  await gotoSettled(page, route);
  await renderEverything(page);
}

test('the overflow check reports a block wider than the page', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.ZOOM_200_SMALL);
  await openRendered(page, CONTROL_ROUTE);
  await injectCss(page, WIDE_BLOCK_CSS);

  expect(await horizontalOverflow(page)).not.toEqual([]);
});

test('the focus check reports a control hidden under a fixed layer', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.ZOOM_200_SMALL);
  await openRendered(page, CONTROL_ROUTE);
  await injectCss(page, COVER_CSS);

  expect((await walkByKeyboard(page, 1)).covered).not.toEqual([]);
});

test('the keyboard walk reports the controls behind a two control trap', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.ZOOM_200_SMALL);
  await openRendered(page, CONTROL_ROUTE);
  await page.evaluate(() => {
    const [first, second] = [...document.querySelectorAll<HTMLElement>('a[href]')].filter((link) =>
      link.checkVisibility({ visibilityProperty: true }),
    );
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Tab') return;
        event.preventDefault();
        (document.activeElement === first ? second : first)?.focus();
      },
      { capture: true },
    );
  });

  expect((await walkByKeyboard(page)).unreached).not.toEqual([]);
});

test('the cut text check reports text behind an ellipsis', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
  await gotoSettled(page, CONTROL_ROUTE);
  await injectCss(page, TEXT_SPACING_STYLE);
  await renderEverything(page);
  await injectCss(page, CUT_CSS);

  expect(await cutText(page)).not.toEqual([]);
});

for (const { path, locale } of ANSWERED_HOMES) {
  test(`${path} cuts no text at 320 with text spacing once a question is answered`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    await installMockBackend(page, { ask: 'happy', locale });
    await openShell(page, path);
    await askShell(page, QUESTION);
    await expect(page.getByTestId('footer-receipt')).toHaveCount(1);
    await injectCss(page, TEXT_SPACING_STYLE);
    await renderEverything(page);

    expect(await cutText(page)).toEqual([]);
  });
}

for (const path of PUBLIC_ROUTES.links) {
  test(`${path} shows the whole ticker at 320 with text spacing and motion off`, async ({
    page,
  }) => {
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    await freezeMotion(page);
    await gotoSettled(page, path);
    await expect(page.locator('body')).toHaveAttribute('data-motion', 'reduce');
    await injectCss(page, TEXT_SPACING_STYLE);
    await renderEverything(page);

    expect(await cutText(page)).toEqual([]);
  });
}

test('no design system page cuts text at 320 with text spacing', async ({ page }) => {
  test.slow();
  await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
  for (const route of DESIGN_SYSTEM_ROUTES) {
    await gotoSettled(page, route);
    await injectCss(page, TEXT_SPACING_STYLE);
    await renderEverything(page);

    expect.soft(await cutText(page), route).toEqual([]);
  }
});

for (const route of SWEPT_ROUTES) {
  test(`${route} fits 320 with WCAG 1.4.12 text spacing and stays usable at 200% zoom`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    await gotoSettled(page, route);
    const removeSpacing = await injectCss(page, TEXT_SPACING_STYLE);
    await renderEverything(page);
    expect
      .soft(await horizontalOverflow(page), 'sideways scroll at 320 with text spacing')
      .toEqual([]);
    expect.soft(await cutText(page), 'text cut at 320 with text spacing').toEqual([]);
    await removeSpacing();

    for (const viewport of ZOOM_VIEWPORTS) {
      const size = `${viewport.width}x${viewport.height}`;
      await page.setViewportSize(viewport);
      await renderEverything(page);

      expect.soft(await horizontalOverflow(page), `sideways scroll at ${size}`).toEqual([]);
      await expect
        .soft(page.locator(`${MENU_TRIGGER}:visible`), `menu button at ${size}`)
        .toHaveCount(1);
      const walk = await walkByKeyboard(page);
      expect.soft(walk.covered, `covered focus at ${size}`).toEqual([]);
      expect.soft(walk.unreached, `never reached by keyboard at ${size}`).toEqual([]);
    }
  });
}
