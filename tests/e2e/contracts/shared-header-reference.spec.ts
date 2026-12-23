import { SITE_LOCALE } from '@/content/site-locale';
import { rewriteDocuments } from '@/tests/e2e/_helpers/document-rewrite';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { headerControls, headerReferenceProblems } from '@/tests/e2e/_helpers/header-reference';
import { expect, test } from '@/tests/e2e/_helpers/test';

const { DESKTOP, PHONE } = VIEWPORTS;
const ENGLISH_HOME_LANGUAGES = { en: '/', pt: '/pt' } as const;
const MENU_TRIGGER = /<button[^>]*menu-trigger[^>]*>[\s\S]*?<\/button>/g;
const CV_LINK = /<a[^>]*href="\/cv"[^>]*>VIEW_CV<\/a>/g;
const PT_HOME_LANGUAGE_LINK = /<a[^>]*hrefLang="pt"[^>]*href="\/pt"[^>]*>/g;

test.describe('the header reference names what the content declares, not what another page shows', {
  tag: '@cross-browser',
}, () => {
  test.describe('on a wide screen', () => {
    test.use({ viewport: DESKTOP, javaScriptEnabled: false });

    test('the untouched home header has every control the content declares', async ({ page }) => {
      await page.goto('/');
      expect(
        await headerReferenceProblems(page, {
          locale: SITE_LOCALE.en,
          languageHrefs: ENGLISH_HOME_LANGUAGES,
          wide: true,
        }),
      ).toEqual([]);
    });

    test('a control lost on the home page and on /cv together still matches between the two, and the reference reports it on both', async ({
      page,
    }) => {
      await page.goto('/');
      const healthyHome = await headerControls(page);
      await rewriteDocuments(page, (html) => html.replace(MENU_TRIGGER, '').replace(CV_LINK, ''));

      await page.goto('/');
      const brokenHome = await headerControls(page);
      const homeProblems = await headerReferenceProblems(page, {
        locale: SITE_LOCALE.en,
        languageHrefs: ENGLISH_HOME_LANGUAGES,
        wide: true,
      });
      await page.goto('/cv');
      const brokenCv = await headerControls(page);
      const cvProblems = await headerReferenceProblems(page, {
        locale: SITE_LOCALE.en,
        languageHrefs: { en: '/cv', pt: '/pt/cv' },
        wide: true,
      });

      expect(brokenHome.length, 'the rewrite removed controls from the home header').toBeLessThan(
        healthyHome.length,
      );
      expect(brokenCv, 'the comparison with the home header sees nothing wrong').toEqual(
        brokenHome,
      );
      expect(homeProblems).toEqual(['missing button "Open menu"', 'missing link "VIEW_CV" to /cv']);
      expect(cvProblems).toEqual(homeProblems);
    });

    test('a language link that goes to the wrong page is reported with both addresses', async ({
      page,
    }) => {
      await page.goto('/cv');
      expect(
        await headerReferenceProblems(page, {
          locale: SITE_LOCALE.en,
          languageHrefs: { en: '/cv', pt: '/pt/summary' },
          wide: true,
        }),
      ).toEqual(['the pt language link goes to /pt/cv, expected /pt/summary']);
    });

    test('a missing language link is reported with the address it should have', async ({
      page,
    }) => {
      await rewriteDocuments(page, (html) => html.replace(PT_HOME_LANGUAGE_LINK, '<a hidden>'));
      await page.goto('/');
      expect(
        await headerReferenceProblems(page, {
          locale: SITE_LOCALE.en,
          languageHrefs: ENGLISH_HOME_LANGUAGES,
          wide: true,
        }),
      ).toEqual(['missing the pt language link to /pt']);
    });
  });

  test.describe('on a phone', () => {
    test.use({ viewport: PHONE, javaScriptEnabled: false });

    test('the untouched Portuguese header has the menu, the brand and both language links', async ({
      page,
    }) => {
      await page.goto('/pt');
      expect(
        await headerReferenceProblems(page, {
          locale: SITE_LOCALE.pt,
          languageHrefs: ENGLISH_HOME_LANGUAGES,
          wide: false,
        }),
      ).toEqual([]);
    });

    test('a phone header without its menu trigger is reported', async ({ page }) => {
      await rewriteDocuments(page, (html) => html.replace(MENU_TRIGGER, ''));
      await page.goto('/pt');
      expect(
        await headerReferenceProblems(page, {
          locale: SITE_LOCALE.pt,
          languageHrefs: ENGLISH_HOME_LANGUAGES,
          wide: false,
        }),
      ).toEqual(['missing button "Abrir menu"']);
    });
  });
});
