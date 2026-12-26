import { SECTION_ID } from '@/content/section-registry';
import { expect, test } from '@/tests/e2e/_helpers/test';

const TEMPORARY_REDIRECT = 307;

const GUESSABLE = [
  { from: '/resume', to: '/cv', sectionId: null },
  { from: '/projects', to: '/#sec-projects', sectionId: SECTION_ID.projects },
  { from: '/contact', to: '/#sec-contact', sectionId: SECTION_ID.contact },
  { from: '/pt/resume', to: '/pt/cv', sectionId: null },
  { from: '/pt/projects', to: '/pt#sec-projects', sectionId: SECTION_ID.projects },
  { from: '/pt/contact', to: '/pt#sec-contact', sectionId: SECTION_ID.contact },
] as const;

for (const javaScriptEnabled of [true, false]) {
  test.describe(`guessable addresses, JavaScript ${javaScriptEnabled ? 'on' : 'off'}`, {
    tag: '@cross-browser',
  }, () => {
    test.use({ javaScriptEnabled });

    for (const { from, to, sectionId } of GUESSABLE) {
      test(`${from} lands on ${to}`, async ({ page, request, baseURL }) => {
        const answer = await request.get(from, { maxRedirects: 0 });
        expect(answer.status()).toBe(TEMPORARY_REDIRECT);
        expect(answer.headers().location).toBe(to);

        const landing = await page.goto(from);

        expect(landing?.status()).toBe(200);
        await expect(page).toHaveURL(new URL(to, baseURL).href);
        if (sectionId) await expect(page.locator(`#${sectionId}`)).toBeInViewport();
      });
    }
  });
}
