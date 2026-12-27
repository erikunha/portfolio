import type { APIRequestContext, Page } from '@playwright/test';
import { ShellCommand } from '@/content/shell-ui';
import { SITE_HTML_LANG, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { expect, test } from '@/tests/e2e/_helpers/test';

const SHELL_FORM = '[data-testid="shell-form"]';
const SCROLL_STEP_RATIO = 0.8;
const PAGE_TIMEOUT_MS = 30_000;
const SPEC_TIMEOUT_MS = 180_000;
const MAX_WORDS_KEPT_AS_WRITTEN = 12;

const LOCAL_COMMANDS: readonly string[] = Object.values(ShellCommand).filter(
  (command) => command !== ShellCommand.Clear && command !== ShellCommand.AskPrefix,
);

const WRONG_NUMBER_FORMAT: Record<SiteLocale, readonly RegExp[]> = {
  [SITE_LOCALE.en]: [/\d,\d{1,2}(?![\d,.])\s?(dB|kHz|Hz|ms|s|%|mi|bi|M|B|KB|kB)(?![\p{L}])/u],
  [SITE_LOCALE.pt]: [
    /\d\.\d{1,2}(?![\d.])\s?(dB|kHz|Hz|ms|s|%|mi|bi|M|B|KB|kB)(?![\p{L}])/u,
    /(?<!US|R|[\p{L}\d])\$\s?\d/u,
  ],
};

interface Found {
  text: string;
  source: string;
  keptAsWritten: boolean;
  ownLang: string;
}

interface RoutePair {
  [SITE_LOCALE.en]: string;
  [SITE_LOCALE.pt]: string;
}

const pathOf = (url: string): string => new URL(url).pathname;

async function sitemapPairs(request: APIRequestContext): Promise<RoutePair[]> {
  const xml = await (await request.get('/sitemap.xml')).text();
  const pairs = new Map<string, RoutePair>();
  for (const [, entry = ''] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const links = new Map(
      [...entry.matchAll(/hreflang="([^"]+)"\s+href="([^"]+)"/g)].map(
        ([, lang = '', href = '']) => [lang, pathOf(href)],
      ),
    );
    const english = links.get(SITE_HTML_LANG[SITE_LOCALE.en]);
    const portuguese = links.get(SITE_HTML_LANG[SITE_LOCALE.pt]);
    if (english && portuguese) {
      pairs.set(english, { [SITE_LOCALE.en]: english, [SITE_LOCALE.pt]: portuguese });
    }
  }
  return [...pairs.values()];
}

async function scrollThrough(page: Page): Promise<void> {
  await page.evaluate(async (ratio) => {
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (let y = 0; y <= document.documentElement.scrollHeight; y += innerHeight * ratio) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await nextFrame();
      await nextFrame();
    }
  }, SCROLL_STEP_RATIO);
  await page.waitForLoadState('networkidle');
}

async function runLocalCommands(page: Page): Promise<void> {
  const form = page.locator(SHELL_FORM);
  if ((await form.count()) === 0) return;
  await form.scrollIntoViewIfNeeded();
  await waitForHydration(page, SHELL_FORM);
  const input = form.locator('input');
  const log = page.locator('[role="log"]');
  for (const command of LOCAL_COMMANDS) {
    const before = await log.locator('[data-kind]').count();
    await input.fill(command);
    await input.press('Enter');
    await expect
      .poll(() => log.locator('[data-kind]').count(), { message: command })
      .toBeGreaterThan(before + 1);
  }
}

const collect = (page: Page): Promise<Found[]> =>
  page.evaluate(() => {
    const ATTRIBUTES = [
      'aria-label',
      'aria-valuetext',
      'aria-description',
      'aria-roledescription',
      'alt',
      'placeholder',
      'title',
    ];
    const META = [
      'meta[name="description"]',
      'meta[property="og:title"]',
      'meta[property="og:description"]',
      'meta[property="og:image:alt"]',
      'meta[name="twitter:title"]',
      'meta[name="twitter:description"]',
      'meta[name="twitter:image:alt"]',
    ];
    const found: Found[] = [];
    const add = (text: string, source: string, element: Element | null) => {
      const clean = text.replace(/\s+/g, ' ').trim();
      if (!/\p{L}/u.test(clean)) return;
      const tagged = element?.closest('[lang]');
      found.push({
        text: clean,
        source,
        keptAsWritten: Boolean(element?.closest('[translate="no"]')),
        ownLang:
          tagged && tagged !== document.documentElement ? (tagged.getAttribute('lang') ?? '') : '',
      });
    };
    const describe = (element: Element) =>
      `${element.tagName.toLowerCase()}${element.classList.length ? `.${[...element.classList].join('.')}` : ''}`;
    const visit = (element: Element, host: Element | null) => {
      if (['SCRIPT', 'STYLE', 'TEMPLATE', 'NEXT-ROUTE-ANNOUNCER'].includes(element.tagName)) return;
      const owner = host ?? element;
      for (const name of ATTRIBUTES) {
        const value = element.getAttribute(name);
        if (value) add(value, `${describe(element)}[${name}]`, owner);
      }
      if (element.tagName === 'NOSCRIPT' && !host) {
        const parsed = new DOMParser().parseFromString(element.textContent ?? '', 'text/html');
        for (const child of parsed.body.querySelectorAll('*')) visit(child, element);
        return;
      }
      for (const node of element.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) add(node.textContent ?? '', describe(element), owner);
      }
      if (host) return;
      for (const pseudo of ['::before', '::after']) {
        const content = getComputedStyle(element, pseudo).content;
        const quoted = /^"(.*)"$/s.exec(content)?.[1];
        if (quoted) add(quoted, `${describe(element)}${pseudo}`, element);
      }
      for (const child of element.children) visit(child, null);
    };
    visit(document.body, null);
    add(document.title, 'title', document.querySelector('title'));
    for (const selector of META) {
      const element = document.head.querySelector(selector) ?? document.querySelector(selector);
      add(element?.getAttribute('content') ?? '', selector, element);
    }
    const descriptions = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      for (const [key, value] of Object.entries(node)) {
        if (key === 'description' && typeof value === 'string') add(value, 'json-ld', null);
        else descriptions(value);
      }
    };
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      descriptions(JSON.parse(script.textContent ?? 'null'));
    }
    return found;
  });

async function readPage(page: Page, route: string) {
  await page.goto(route, { timeout: PAGE_TIMEOUT_MS });
  await scrollThrough(page);
  await runLocalCommands(page);
  return {
    found: await collect(page),
    image: await page.evaluate(
      () => document.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? '',
    ),
  };
}

const unique = (lines: string[]): string[] => [...new Set(lines)].sort();

const sameInBoth = (mine: Found[], other: Found[]): Found[] => {
  const theirs = new Set(other.map((entry) => entry.text));
  return mine.filter((entry) => !entry.keptAsWritten && theirs.has(entry.text));
};

test.describe('one language per page', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('no page shows text of the other language', async ({ page, request }) => {
    test.setTimeout(SPEC_TIMEOUT_MS);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/*', (route) =>
      route.request().method() === 'GET' ? route.fallback() : route.abort(),
    );
    const [unknownEnglish, unknownPortuguese] = PUBLIC_ROUTES.notFound;
    const pairs: RoutePair[] = [
      ...(await sitemapPairs(request)),
      { [SITE_LOCALE.en]: unknownEnglish, [SITE_LOCALE.pt]: unknownPortuguese },
    ];
    expect(pairs.length, 'the sitemap lists no hreflang pair').toBeGreaterThan(1);

    const untranslated: string[] = [];
    const dishonestLang: string[] = [];
    const numberFormat: string[] = [];
    const sentencesKeptAsWritten: string[] = [];
    const sharedImages: string[] = [];

    for (const pair of pairs) {
      const pages = {
        [SITE_LOCALE.en]: await readPage(page, pair[SITE_LOCALE.en]),
        [SITE_LOCALE.pt]: await readPage(page, pair[SITE_LOCALE.pt]),
      };
      for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt] as const) {
        const otherLocale = locale === SITE_LOCALE.en ? SITE_LOCALE.pt : SITE_LOCALE.en;
        const mine = pages[locale].found;
        const theirs = pages[otherLocale].found;
        const route = pair[locale];
        const line = (entry: Found) => `${route} · ${entry.source} · ${entry.text}`;
        untranslated.push(...sameInBoth(mine, theirs).map(line));
        const theirTexts = new Set(theirs.map((entry) => entry.text));
        dishonestLang.push(
          ...mine
            .filter((entry) => entry.ownLang === SITE_HTML_LANG[otherLocale])
            .filter((entry) => !theirTexts.has(entry.text))
            .map(line),
        );
        numberFormat.push(
          ...mine
            .filter(
              (entry) => !entry.keptAsWritten && entry.ownLang !== SITE_HTML_LANG[otherLocale],
            )
            .filter((entry) => WRONG_NUMBER_FORMAT[locale].some((rule) => rule.test(entry.text)))
            .map(line),
        );
        sentencesKeptAsWritten.push(
          ...mine
            .filter((entry) => entry.keptAsWritten && !entry.ownLang)
            .filter((entry) => entry.text.split(' ').length > MAX_WORDS_KEPT_AS_WRITTEN)
            .map(line),
        );
      }
      const images = [pages[SITE_LOCALE.en].image, pages[SITE_LOCALE.pt].image];
      if (images[0] && images[0] === images[1]) sharedImages.push(pair[SITE_LOCALE.pt]);
    }

    expect.soft(unique(untranslated), 'text identical in both languages').toEqual([]);
    expect.soft(unique(dishonestLang), 'lang of the other language on text it lacks').toEqual([]);
    expect.soft(unique(numberFormat), 'number written the other way').toEqual([]);
    expect
      .soft(unique(sentencesKeptAsWritten), 'translate="no" is for names, not sentences')
      .toEqual([]);
    expect.soft(sharedImages, 'one social image for both languages').toEqual([]);
  });
});
