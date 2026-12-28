import type { APIRequestContext, Page } from '@playwright/test';
import { isKeptWithin } from '@/__tests__/helpers/pt-copy';
import { isKeptAsWritten } from '@/content/kept-terms';
import { ShellCommand } from '@/content/shell-ui';
import { SITE_HTML_LANG, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { trackPendingRequests } from '@/tests/e2e/_helpers/pending-requests';
import { PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, test } from '@/tests/e2e/_helpers/test';

const SHELL_FORM = '[data-testid="shell-form"]';
const SCROLL_STOPS = 'main section:visible, footer:visible';
const PAGE_TIMEOUT_MS = 30_000;
const SPEC_TIMEOUT_MS = 180_000;
const MAX_WORDS_KEPT_AS_WRITTEN = 12;
const NOT_OUR_COPY = '[data-from-feed], .ctz';
const SOURCE_CODE = 'pre, code, kbd';
const SUBJECT_KEYS: readonly string[] = ['knowsAbout', 'skills'];
const SUBJECT_SEPARATOR = ', ';

const LOCAL_COMMANDS: readonly string[] = Object.values(ShellCommand).filter(
  (command) => command !== ShellCommand.Clear && command !== ShellCommand.AskPrefix,
);

const WRONG_NUMBER_FORMAT: Record<SiteLocale, readonly RegExp[]> = {
  [SITE_LOCALE.en]: [/\d,\d{1,2}(?![\d,.])\s?(dB|kHz|Hz|ms|s|%|mi|bi|M|B|KB|kB)(?![\p{L}])/u],
  [SITE_LOCALE.pt]: [
    /\d\.\d{1,2}(?![\d.])\s?(dB|kHz|Hz|ms|s|%|mi|bi|M|B|KB|kB)(?![\p{L}])/u,
    /(?<!US|R|[\p{L}\d])\$\s?\d/u,
    /(?<![\p{L}\d.])-\d+\.\d+(?![\d.])/u,
  ],
};

interface Found {
  text: string;
  source: string;
  keptAsWritten: boolean;
  ownLang: string;
  sourceCode: boolean;
  wholes: string[];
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

type PendingRequests = ReturnType<typeof trackPendingRequests>;

async function scrollThrough(page: Page): Promise<void> {
  for (const block of await page.locator(SCROLL_STOPS).all()) {
    await scrollToCenter(block);
  }
}

async function runLocalCommands(page: Page): Promise<void> {
  const form = page.locator(SHELL_FORM);
  if ((await form.count()) === 0) return;
  await scrollToCenter(form);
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
  page.evaluate(
    ({ notOurCopy, sourceCode, subjectKeys, separator }) => {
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
      const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
      const add = (
        text: string,
        source: string,
        element: Element | null,
        wholes: Element[] = [],
      ) => {
        const clean = tidy(text);
        if (!/\p{L}/u.test(clean) || element?.closest(notOurCopy)) return;
        const tagged = element?.closest('[lang]');
        found.push({
          text: clean,
          source,
          keptAsWritten: Boolean(element?.closest('[translate="no"]')),
          ownLang:
            tagged && tagged !== document.documentElement
              ? (tagged.getAttribute('lang') ?? '')
              : '',
          sourceCode: Boolean(element?.closest(sourceCode)),
          wholes: wholes.map((whole) => tidy(whole.textContent ?? '')),
        });
      };
      const describe = (element: Element) =>
        `${element.tagName.toLowerCase()}${element.classList.length ? `.${[...element.classList].join('.')}` : ''}`;
      const visit = (element: Element, host: Element | null) => {
        if (['SCRIPT', 'STYLE', 'TEMPLATE', 'NEXT-ROUTE-ANNOUNCER'].includes(element.tagName))
          return;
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
          if (node.nodeType !== Node.TEXT_NODE) continue;
          const marked = element.closest('[translate="no"]');
          const wholes = [element.parentElement, marked].filter((whole) => whole !== null);
          add(node.textContent ?? '', describe(element), owner, wholes);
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
          else if (subjectKeys.includes(key)) {
            for (const subject of [value].flat().join(separator).split(separator)) {
              add(subject, `json-ld ${key}`, null);
            }
          } else descriptions(value);
        }
      };
      for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
        descriptions(JSON.parse(script.textContent ?? 'null'));
      }
      return found;
    },
    {
      notOurCopy: NOT_OUR_COPY,
      sourceCode: SOURCE_CODE,
      subjectKeys: SUBJECT_KEYS,
      separator: SUBJECT_SEPARATOR,
    },
  );

async function readPage(page: Page, route: string, requests: PendingRequests) {
  await page.goto(route, { timeout: PAGE_TIMEOUT_MS });
  await scrollThrough(page);
  await requests.answered();
  await runLocalCommands(page);
  return {
    found: await collect(page),
    image: await page.evaluate(
      () => document.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? '',
    ),
  };
}

const unique = (lines: string[]): string[] => [...new Set(lines)].sort();

const readsInBoth = (entry: Found): boolean =>
  entry.sourceCode ||
  isKeptAsWritten(entry.text, entry.keptAsWritten) ||
  entry.wholes.some((whole) => isKeptWithin(entry.text, whole, entry.keptAsWritten));

const sameInBoth = (mine: Found[], other: Found[]): Found[] => {
  const theirs = new Set(other.filter((entry) => !entry.sourceCode).map((entry) => entry.text));
  return mine.filter((entry) => theirs.has(entry.text) && !readsInBoth(entry));
};

test.describe('one language per page', () => {
  test.use({ viewport: VIEWPORTS.DESKTOP });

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
    const requests = trackPendingRequests(page);

    for (const pair of pairs) {
      const pages = {
        [SITE_LOCALE.en]: await readPage(page, pair[SITE_LOCALE.en], requests),
        [SITE_LOCALE.pt]: await readPage(page, pair[SITE_LOCALE.pt], requests),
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
