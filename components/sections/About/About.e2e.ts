import { aboutContent } from '@/content/about';
import { SITE_LOCALE } from '@/content/site-locale';
import { WIDTH } from '../../../tests/e2e/_helpers/geometry';
import { lastLineOrphansIn } from '../../../tests/e2e/_helpers/line-words';
import { expect, test } from '../../../tests/e2e/_helpers/test';

const DESKTOP = { width: WIDTH.DESKTOP, height: 900 };
const SHORT_TAIL_MAX_CHARS = 8;
const CODE_WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE, WIDTH.TABLET, WIDTH.DESKTOP];

test.describe('About', () => {
  test('the code panel header carries the repo link on one row and no copy control', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    const panel = page.locator('.ab-code');
    await panel.scrollIntoViewIfNeeded();
    await expect(panel).toBeVisible();

    await expect(
      panel.getByRole('button', { name: /copy/i }),
      'the decorative code excerpt carries no copy control',
    ).toHaveCount(0);

    const link = panel.getByRole('link', {
      name: `${aboutContent[SITE_LOCALE.en].code.repoLabel} ${aboutContent[SITE_LOCALE.en].code.repoNewTabNote}`,
      exact: true,
    });
    await expect(link).toBeVisible();
    await expect(link).toContainText(aboutContent[SITE_LOCALE.en].code.repoLabel);
    await expect(link, 'the name comes from the content').not.toHaveAttribute('aria-label');

    const header = await panel.locator('.panel-head').evaluate((element) => {
      const children = [...element.children];
      const title = element.querySelector('.panel-title')?.getBoundingClientRect();
      const link = element.querySelector('a')?.getBoundingClientRect();
      return {
        children: children.length,
        linkLeft: link?.left ?? 0,
        titleRight: title?.right ?? 0,
      };
    });
    expect(header.children, 'the header holds the marker, the title and one control').toBe(3);
    expect(
      header.linkLeft,
      'the header must stay on one row, the control no longer competes with the title',
    ).toBeGreaterThanOrEqual(header.titleRight - 1);
  });

  test('the repo link points at the GitHub profile', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    const link = page.locator('.ab-code').getByRole('link', {
      name: `${aboutContent[SITE_LOCALE.en].code.repoLabel} ${aboutContent[SITE_LOCALE.en].code.repoNewTabNote}`,
      exact: true,
    });
    await expect(link).toHaveAttribute('href', aboutContent[SITE_LOCALE.en].code.repoHref);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
  });

  for (const width of [320, 375, 768, WIDTH.DESKTOP]) {
    test(`the retry code wraps inside its panel at ${width}px without a sideways scroll`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      const region = page.locator('.ab-code-scroll');
      await region.scrollIntoViewIfNeeded();
      const fit = await region.evaluate((element) => ({
        region: element.scrollWidth - element.clientWidth,
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      expect(fit.region, 'the code region scrolls sideways').toBeLessThanOrEqual(0);
      expect(fit.page, 'the page scrolls sideways').toBeLessThanOrEqual(0);
      await expect(region, 'the labelled region stays a keyboard tab stop').toHaveAttribute(
        'tabindex',
        '0',
      );
    });
  }
  for (const width of CODE_WIDTHS) {
    test(`no line of the retry code ends on a lone short token at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await page.locator('.ab-code-scroll').scrollIntoViewIfNeeded();
      expect(
        await lastLineOrphansIn(page, '.ab-code .ab-line', SHORT_TAIL_MAX_CHARS),
        'a wrapped line keeps its last short token with the word before it',
      ).toEqual([]);
    });
  }

  test('a selection of the retry code copies its newlines and its blank line', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    const source = aboutContent[SITE_LOCALE.en].code.tokens.map((token) => token.text).join('');
    const selected = await page.locator('.ab-code pre').evaluate((element) => {
      const selection = window.getSelection();
      selection?.selectAllChildren(element);
      return selection?.toString() ?? '';
    });
    expect(selected).toBe(source);
  });
});
