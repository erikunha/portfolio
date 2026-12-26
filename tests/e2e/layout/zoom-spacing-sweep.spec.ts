import {
  DS_NAV_GROUPS,
  DS_ROOT_PATH,
  type NavLink,
} from '@/app/(en)/design-system/_components/ds-nav';
import { errorsContent } from '@/content/errors';
import { linksContent } from '@/content/links';
import { privacyContent } from '@/content/privacy';
import { profile } from '@/content/profile';
import { readingViews } from '@/content/reading-views';
import { SITE_HTML_LANG, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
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
import { expect, type Locator, type Page, test } from '@/tests/e2e/_helpers/test';
import { renderEverything } from '@/tests/e2e/_helpers/words';

const ZOOM_VIEWPORTS = [VIEWPORTS.ZOOM_200_SMALL, VIEWPORTS.ZOOM_200];
const SWEPT_ROUTES = Object.values(PUBLIC_ROUTES).flat();
const CONTROL_ROUTE = PUBLIC_ROUTES.home[0];
const DESIGN_SYSTEM_LINKS = DS_NAV_GROUPS.flatMap(({ links }) => links);
const DESIGN_SYSTEM_HEADINGS: Partial<Record<string, string>> = { [DS_ROOT_PATH]: 'DESIGN SYSTEM' };
const MAX_TAB_STOPS = 300;
const REPORTED_TEXT_CHARS = 40;
const WIDE_BLOCK_CSS = 'main::after { content: ""; display: block; width: 2000px; height: 1px; }';
const COVER_CSS =
  'body::after { content: ""; position: fixed; inset: 0 0 auto 0; height: 100vh; z-index: 2147483647; background: black; }';
const CUT_CSS =
  'main p, h2, h3, li { white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }';
const CUT_TOLERANCE_PX = 1;
const QUESTION = 'are you there?';
const SKIP_LINKS = '.skip-to-content, .mixer-skip-link';
const ANSWERED_HOMES = [
  { path: PUBLIC_ROUTES.home[0], locale: SITE_LOCALE.en },
  { path: PUBLIC_ROUTES.home[1], locale: SITE_LOCALE.pt },
] as const;
const CUT_ON_PURPOSE = [
  { selector: '.sr-only', reason: 'text for screen readers that is never drawn' },
  {
    selector: '.skip-to-content:not(:focus), .mixer-skip-link:not(:focus)',
    reason: 'a skip link that is drawn once it takes the focus',
  },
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

const HIDDEN_FOCUS = [
  {
    name: 'a full screen layer drawn by main::after',
    html: '<style>main::after { content: ""; position: fixed; inset: 0; background: black; }</style><main><button>Send</button></main>',
  },
  {
    name: 'an ancestor with no height that hides its overflow',
    html: '<main style="min-height: 100vh"><div style="height: 0; overflow: hidden"><button>Send</button></div></main>',
  },
  {
    name: 'a clip path that leaves nothing',
    html: '<main style="min-height: 100vh"><button style="clip-path: inset(100%)">Send</button></main>',
  },
  {
    name: 'a layer of main::after that takes no pointer',
    html: '<style>main::after { content: ""; position: fixed; inset: 0; background: black; pointer-events: none; }</style><main><button>Send</button></main>',
  },
  {
    name: 'an element on top that takes no pointer',
    html: '<main><button>Send</button><div style="position: fixed; inset: 0; background: black; pointer-events: none"></div></main>',
  },
  {
    name: 'its own zero opacity',
    html: '<main><button style="opacity: 0">Send</button></main>',
  },
  {
    name: 'the zero opacity of an ancestor',
    html: '<main><div style="opacity: 0"><button>Send</button></div></main>',
  },
] as const;
const VISIBLE_FOCUS = [
  {
    name: 'a click area bigger than its text',
    boxes: 1,
    html: '<main><a href="#to" style="display: inline-block; padding: 40px"><span>go</span></a></main>',
  },
  {
    name: 'an inline link broken over two lines',
    boxes: 2,
    html: '<main><p style="font: 16px/2 monospace; width: 20ch">aaaaaaaaaa <a href="#to">bbbb cccccc</a> dddd</p></main>',
  },
  {
    name: 'a hidden input whose label draws it',
    boxes: 1,
    html: '<main><label><input type="checkbox" style="position: absolute; opacity: 0"><span style="position: relative; display: inline-block; width: 40px; height: 40px; background: black"></span></label></main>',
  },
  {
    name: 'a see-through layer on top that takes no pointer',
    boxes: 1,
    html: '<main><a href="#to">go</a><div style="position: fixed; inset: 0; background: rgb(0 0 0 / 50%); pointer-events: none"></div></main>',
  },
] as const;
const LONG_TEXT = 'a sentence that is far too long for the box that holds it';
const HIDDEN_TEXT = [
  {
    name: 'a clip path that cuts part of a line',
    html: `<main><p style="width: max-content; clip-path: inset(0 60% 0 0)">${LONG_TEXT}</p></main>`,
  },
  {
    name: 'a clip path of a shape the check cannot read',
    html: `<main><p style="clip-path: circle(10px)">${LONG_TEXT}</p></main>`,
  },
  {
    name: 'paint containment around a line that does not wrap',
    html: `<main><div style="contain: paint; width: 40px; white-space: nowrap">${LONG_TEXT}</div></main>`,
  },
  {
    name: 'a placeholder wider than its input',
    html: `<main><input aria-label="Name" style="width: 80px" placeholder="${LONG_TEXT}"></main>`,
  },
  {
    name: 'a placeholder taller than its text area',
    html: `<main><textarea aria-label="Message" rows="1" style="width: 80px" placeholder="${LONG_TEXT}"></textarea></main>`,
  },
  {
    name: 'a placeholder in a field that its parent cuts',
    html: '<main><div style="width: 60px; overflow: hidden"><input aria-label="Name" style="width: 300px" placeholder="a placeholder that fits"></div></main>',
  },
  {
    name: 'a placeholder in a field that a clip path cuts',
    html: '<main><input aria-label="Name" style="width: 300px; clip-path: inset(0 80% 0 0)" placeholder="a placeholder that fits"></main>',
  },
] as const;
const REVEAL_IN_PROGRESS = `<style>
  @keyframes reveal { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0); } }
  p { width: max-content; animation: reveal 600ms steps(4, end) both; }
</style><main><p>a line that is still being typed</p></main>`;
const CUT_SKIP_LINK =
  '<a class="skip-to-content" href="#to" style="display: block; width: 40px; overflow: hidden; white-space: nowrap">Skip to the main content</a><main id="to"></main>';
const WHOLE_TEXT = `<main>
  <p style="clip-path: inset(-4px)">${LONG_TEXT}</p>
  <p style="clip-path: inset(0 calc(0% - 9px) 0 0)">${LONG_TEXT}</p>
  <div style="contain: paint">${LONG_TEXT}</div>
  <input aria-label="Name" style="width: 300px" placeholder="Name">
  <textarea aria-label="Message" rows="6" style="width: 300px" placeholder="${LONG_TEXT}"></textarea>
</main>`;

type SweptRoute = (typeof PUBLIC_ROUTES)[keyof typeof PUBLIC_ROUTES][number];
type PageProof = { status: number; locale: SiteLocale; marks: (page: Page) => Locator[] };

const OK_STATUS = 200;
const NOT_FOUND_STATUS = 404;

const heading = (page: Page, level: number, name: string) =>
  page.getByRole('heading', { level, name, exact: true });
const homePage = (locale: SiteLocale): PageProof => ({
  status: OK_STATUS,
  locale,
  marks: (page) => [page.getByTestId('hero-name').filter({ hasText: profile.displayName })],
});
const cvPage = (locale: SiteLocale): PageProof => ({
  status: OK_STATUS,
  locale,
  marks: (page) => [heading(page, 2, readingViews[locale].cv.headings.education)],
});
const summaryPage = (locale: SiteLocale): PageProof => ({
  status: OK_STATUS,
  locale,
  marks: (page) => [
    page.getByRole('region', { name: readingViews[locale].summary.statsLabel, exact: true }),
  ],
});
const privacyPage = (locale: SiteLocale): PageProof => ({
  status: OK_STATUS,
  locale,
  marks: (page) => [heading(page, 1, privacyContent[locale].heading)],
});
const linksPage = (locale: SiteLocale): PageProof => ({
  status: OK_STATUS,
  locale,
  marks: (page) => [heading(page, 1, linksContent.copy.pageHeading[locale])],
});
const missingPage = (locale: SiteLocale): PageProof => ({
  status: NOT_FOUND_STATUS,
  locale,
  marks: (page) => [
    heading(page, 1, errorsContent[locale].notFound.code),
    page.getByRole('link', { name: errorsContent[locale].notFound.home.label, exact: true }),
  ],
});

const designSystemPage = ({ href, label }: NavLink): PageProof => ({
  status: OK_STATUS,
  locale: SITE_LOCALE.en,
  marks: (page) => [heading(page, 1, DESIGN_SYSTEM_HEADINGS[href] ?? label)],
});

const PAGE_PROOFS: Record<SweptRoute, PageProof> = {
  [PUBLIC_ROUTES.home[0]]: homePage(SITE_LOCALE.en),
  [PUBLIC_ROUTES.home[1]]: homePage(SITE_LOCALE.pt),
  [PUBLIC_ROUTES.reading[0]]: cvPage(SITE_LOCALE.en),
  [PUBLIC_ROUTES.reading[1]]: cvPage(SITE_LOCALE.pt),
  [PUBLIC_ROUTES.reading[2]]: summaryPage(SITE_LOCALE.en),
  [PUBLIC_ROUTES.reading[3]]: summaryPage(SITE_LOCALE.pt),
  [PUBLIC_ROUTES.reading[4]]: privacyPage(SITE_LOCALE.en),
  [PUBLIC_ROUTES.reading[5]]: privacyPage(SITE_LOCALE.pt),
  [PUBLIC_ROUTES.links[0]]: linksPage(SITE_LOCALE.pt),
  [PUBLIC_ROUTES.links[1]]: linksPage(SITE_LOCALE.en),
  [PUBLIC_ROUTES.notFound[0]]: missingPage(SITE_LOCALE.en),
  [PUBLIC_ROUTES.notFound[1]]: missingPage(SITE_LOCALE.pt),
};

async function pageProblems(
  page: Page,
  status: number | undefined,
  proof: PageProof,
): Promise<string[]> {
  const problems: string[] = [];
  if (status !== proof.status) problems.push(`status ${status}, expected ${proof.status}`);
  const lang = await page.locator('html').getAttribute('lang');
  if (lang !== SITE_HTML_LANG[proof.locale]) problems.push(`language ${lang}`);
  for (const mark of proof.marks(page)) {
    if ((await mark.count()) === 0) problems.push(`missing ${mark}`);
  }
  return problems;
}

async function openFixture(page: Page, html: string): Promise<void> {
  await page.setContent(
    `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">${html}`,
  );
}

async function waitForFiniteAnimations(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.timeline !== document.timeline ||
          animation.playState !== 'running' ||
          animation.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY,
      ),
  );
}

async function cutText(page: Page): Promise<string[]> {
  await waitForFiniteAnimations(page);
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
      const pixels = (value: string, size: number) => {
        if (/[a-z]\(/.test(value.replaceAll('calc(', ''))) return Number.NaN;
        const terms = [...value.matchAll(/([+-]\s+)?(-?[\d.]+(?:e-?\d+)?)(px|%)?/g)];
        if (terms.length === 0) return Number.NaN;
        return terms.reduce((sum, [, sign, amount, unit]) => {
          const length = unit === '%' ? (Number(amount) / 100) * size : Number(amount);
          return sum + (sign?.startsWith('-') ? -length : length);
        }, 0);
      };
      const clipPathArea = (box: Element, clipPath: string) => {
        const inset = /^inset\((.*)\)$/.exec(clipPath)?.[1];
        const sides = inset?.split(' round ')[0]?.match(/calc\([^()]*\)|\S+/g) ?? [];
        const [top = '', right = top, bottom = top, left = right] = sides;
        const bounds = box.getBoundingClientRect();
        const x = {
          start: bounds.left + pixels(left, bounds.width),
          end: bounds.right - pixels(right, bounds.width),
        };
        const y = {
          start: bounds.top + pixels(top, bounds.height),
          end: bounds.bottom - pixels(bottom, bounds.height),
        };
        return [x.start, x.end, y.start, y.end].some(Number.isNaN) ? null : { x, y };
      };
      const paddingBox = (box: Element) => {
        const bounds = box.getBoundingClientRect();
        const left = bounds.left + box.clientLeft;
        const top = bounds.top + box.clientTop;
        return {
          x: { start: left, end: left + box.clientWidth },
          y: { start: top, end: top + box.clientHeight },
        };
      };
      const isCut = (owner: Element, rect: DOMRect) => {
        let x = { start: rect.left, end: rect.right };
        let y = { start: rect.top, end: rect.bottom };
        let position = 'static';
        for (let box: Element | null = owner; box; box = box.parentElement) {
          if (box === document.body || box === document.documentElement) break;
          const style = getComputedStyle(box);
          if (style.clipPath !== 'none') {
            const area = clipPathArea(box, style.clipPath);
            if (!area || outside(x, area.x) || outside(y, area.y)) return true;
          }
          const sized = box.clientWidth !== 0 || box.clientHeight !== 0;
          if (sized && /paint|strict|content/.test(style.contain)) {
            const inner = paddingBox(box);
            if (outside(x, inner.x) || outside(y, inner.y)) return true;
          }
          const escaped =
            (position === 'absolute' && style.position === 'static') || position === 'fixed';
          if (escaped && style.transform === 'none') continue;
          position = style.position;
          if (!sized) continue;
          const inner = paddingBox(box);
          if (clips(style.overflowX) && outside(x, inner.x)) return true;
          if (clips(style.overflowY) && outside(y, inner.y)) return true;
          if (scrolls(style.overflowX)) x = clamp(x, inner.x);
          if (scrolls(style.overflowY)) y = clamp(y, inner.y);
        }
        return outside(x, { start: 0, end: document.documentElement.clientWidth });
      };

      const cutPlaceholder = (field: HTMLInputElement | HTMLTextAreaElement) => {
        const style = getComputedStyle(field);
        const width =
          field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const height =
          field.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
        const wraps = field instanceof HTMLTextAreaElement;
        const probe = document.createElement('div');
        Object.assign(probe.style, {
          position: 'absolute',
          visibility: 'hidden',
          width: wraps ? `${width}px` : 'max-content',
          whiteSpace: wraps ? 'pre-wrap' : 'pre',
          overflowWrap: 'break-word',
          fontFamily: style.fontFamily,
          fontSize: style.fontSize,
          fontStyle: style.fontStyle,
          fontWeight: style.fontWeight,
          fontStretch: style.fontStretch,
          letterSpacing: style.letterSpacing,
          wordSpacing: style.wordSpacing,
          textTransform: style.textTransform,
          textIndent: style.textIndent,
          lineHeight: style.lineHeight,
        });
        probe.textContent = field.placeholder;
        document.body.append(probe);
        const drawn = probe.getBoundingClientRect();
        probe.remove();
        if (wraps ? drawn.height > height + tolerance : drawn.width > width + tolerance)
          return true;
        const bounds = field.getBoundingClientRect();
        const left = bounds.left + field.clientLeft + parseFloat(style.paddingLeft);
        const top = bounds.top + field.clientTop + parseFloat(style.paddingTop);
        const line = Math.min(drawn.height, height);
        const start = wraps ? top : top + (height - line) / 2;
        return isCut(field, new DOMRect(left, start, Math.min(drawn.width, width), line));
      };
      const shown = (node: Element) =>
        node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        !allowed.some((selector) => node.closest(selector));
      const label = (node: Element, text: string) => {
        const classes = [...node.classList].map((name) => `.${name}`).join('');
        return `${node.localName}${classes} "${text.trim().slice(0, textChars)}"`;
      };

      const found = new Set<string>();
      for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input[placeholder], textarea[placeholder]',
      )) {
        if (field.value === '' && shown(field) && cutPlaceholder(field)) {
          found.add(label(field, field.placeholder));
        }
      }
      const range = document.createRange();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const owner = node.parentElement;
        if (!owner || !node.textContent?.trim() || !shown(owner)) continue;
        range.selectNodeContents(node);
        if (![...range.getClientRects()].some((rect) => isCut(owner, rect))) continue;
        found.add(label(owner, node.textContent));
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

async function coveredFocusLabel(page: Page): Promise<string | null> {
  await waitForFiniteAnimations(page);
  return page.evaluate((textChars) => {
    const node = document.activeElement as HTMLElement;
    const isOwn = (hit: Element) => node.contains(hit) || hit.closest('label')?.control === node;
    const painted = (element: Element) =>
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const drawnByLabel =
      node.matches('[type="checkbox"], [type="radio"]') &&
      [...((node as HTMLInputElement).labels ?? [])].some(painted);
    const opaque = (color: string) => {
      const alpha = /(?:\/|^rgba\([^,]+,[^,]+,[^,]+,)\s*([\d.]+%?)\)$/.exec(color)?.[1];
      return alpha === undefined || alpha === '1' || alpha === '100%';
    };
    const hides = (element: Element, pseudo: string | null) => {
      const style = getComputedStyle(element, pseudo);
      if (pseudo && style.content === 'none') return false;
      return style.opacity === '1' && opaque(style.backgroundColor);
    };
    const covers = (element: Element) =>
      painted(element) &&
      [null, '::before', '::after'].some(
        (pseudo) => (pseudo !== null || !element.contains(node)) && hides(element, pseudo),
      );
    const points = [...node.getClientRects()].flatMap((box) => [
      [box.left + box.width / 2, box.top + box.height / 2] as const,
      [box.left + 1, box.top + 1] as const,
      [box.right - 1, box.top + 1] as const,
      [box.left + 1, box.bottom - 1] as const,
      [box.right - 1, box.bottom - 1] as const,
    ]);
    const reached = points.filter(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return hit !== null && isOwn(hit);
    });
    const everyLayer = new CSSStyleSheet();
    everyLayer.replaceSync('*, *::before, *::after { pointer-events: auto !important; }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, everyLayer];
    const uncovered = reached.some(([x, y]) => {
      const stack = document.elementsFromPoint(x, y);
      return !stack.slice(0, stack.findIndex(isOwn)).some(covers);
    });
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== everyLayer);
    if (uncovered && (painted(node) || drawnByLabel)) return null;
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

async function focusedSkipLinkProblems(page: Page): Promise<unknown[]> {
  const problems: unknown[] = [];
  let focused = 0;
  for (const link of await page.locator(SKIP_LINKS).all()) {
    await link.focus();
    if (!(await link.evaluate((node) => node === document.activeElement))) continue;
    focused += 1;
    problems.push(...(await cutText(page)), ...(await horizontalOverflow(page)));
    const covered = await coveredFocusLabel(page);
    if (covered) problems.push(covered);
    await link.blur();
  }
  return focused > 0 ? problems : ['no skip link took the focus'];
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

for (const { name, html } of HIDDEN_FOCUS) {
  test(`the focus check reports a control hidden by ${name}`, async ({ page }) => {
    await openFixture(page, html);
    await page.locator('button').focus();

    expect(await coveredFocusLabel(page)).toBe('button "Send"');
  });
}

for (const { name, html, boxes } of VISIBLE_FOCUS) {
  test(`the focus check accepts ${name}`, async ({ page }) => {
    await openFixture(page, html);
    const control = page.locator('a, input');
    await control.focus();
    expect(await control.evaluate((node) => node.getClientRects().length)).toBe(boxes);

    expect(await coveredFocusLabel(page)).toBeNull();
  });
}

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

for (const { name, html } of HIDDEN_TEXT) {
  test(`the cut text check reports ${name}`, async ({ page }) => {
    await openFixture(page, html);

    expect(await cutText(page)).toHaveLength(1);
  });
}

test('the cut text check accepts clipping and fields that leave the text whole', async ({
  page,
}) => {
  await openFixture(page, WHOLE_TEXT);

  expect(await cutText(page)).toEqual([]);
});

test('the cut text check reads a reveal once it has finished', async ({ page }) => {
  await openFixture(page, REVEAL_IN_PROGRESS);

  expect(await cutText(page)).toEqual([]);
});

test('the skip link check reports a skip link that is cut once it has the focus', async ({
  page,
}) => {
  await openFixture(page, CUT_SKIP_LINK);

  expect(await focusedSkipLinkProblems(page)).toEqual([
    expect.stringContaining('a.skip-to-content'),
  ]);
});

test('the page check reports a design system page served for another', async ({ page }) => {
  const [, tokens, components] = DESIGN_SYSTEM_LINKS;
  if (!tokens || !components) throw new Error('the design system lists fewer than three pages');
  const response = await gotoSettled(page, tokens.href);

  expect(await pageProblems(page, response?.status(), designSystemPage(components))).toEqual([
    expect.stringContaining('missing'),
  ]);
});

test('the page check reports a missing page served in place of the home', async ({ page }) => {
  const response = await gotoSettled(page, PUBLIC_ROUTES.notFound[0]);

  expect(await pageProblems(page, response?.status(), PAGE_PROOFS[PUBLIC_ROUTES.home[0]])).toEqual([
    expect.stringContaining('status 404'),
    expect.stringContaining('missing'),
  ]);
});

test('the page check reports another page that answers with the right status', async ({ page }) => {
  const response = await gotoSettled(page, PUBLIC_ROUTES.reading[2]);

  expect(
    await pageProblems(page, response?.status(), PAGE_PROOFS[PUBLIC_ROUTES.reading[0]]),
  ).toEqual([expect.stringContaining('missing')]);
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
  for (const link of DESIGN_SYSTEM_LINKS) {
    const response = await gotoSettled(page, link.href);
    expect
      .soft(await pageProblems(page, response?.status(), designSystemPage(link)), link.href)
      .toEqual([]);
    await injectCss(page, TEXT_SPACING_STYLE);
    await renderEverything(page);

    expect.soft(await cutText(page), link.href).toEqual([]);
    expect.soft(await focusedSkipLinkProblems(page), link.href).toEqual([]);
  }
});

for (const route of SWEPT_ROUTES) {
  test(`${route} fits 320 with WCAG 1.4.12 text spacing and stays usable at 200% zoom`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    const response = await gotoSettled(page, route);
    expect(await pageProblems(page, response?.status(), PAGE_PROOFS[route])).toEqual([]);
    const removeSpacing = await injectCss(page, TEXT_SPACING_STYLE);
    await renderEverything(page);
    expect
      .soft(await horizontalOverflow(page), 'sideways scroll at 320 with text spacing')
      .toEqual([]);
    expect.soft(await cutText(page), 'text cut at 320 with text spacing').toEqual([]);
    expect.soft(await focusedSkipLinkProblems(page), 'focused skip links at 320').toEqual([]);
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
