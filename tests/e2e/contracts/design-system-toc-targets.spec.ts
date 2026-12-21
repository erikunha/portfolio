import { rewriteDocuments } from '@/tests/e2e/_helpers/document-rewrite';
import { expect, test } from '@/tests/e2e/_helpers/test';
import { describeTocProblems, tocTargetProblems } from '@/tests/e2e/_helpers/toc-targets';

const TOKENS = '/design-system/tokens';
const COMPONENTS = '/design-system/components';

async function problemsAfter(
  page: import('@playwright/test').Page,
  path: string,
  rewrite: (html: string) => string,
) {
  await rewriteDocuments(page, rewrite);
  await page.goto(path);
  return tocTargetProblems(page, path);
}

test.describe('the on-this-page check names the route and the element when a link cannot reach a heading', {
  tag: '@cross-browser',
}, () => {
  test('an untouched page with heading targets reports nothing', async ({ page }) => {
    await page.goto(TOKENS);
    expect(describeTocProblems(await tocTargetProblems(page, TOKENS))).toBe('');
  });

  test('a preview container named by the heading before it is a valid target', async ({ page }) => {
    await page.goto(COMPONENTS);
    expect(describeTocProblems(await tocTargetProblems(page, COMPONENTS))).toBe('');
  });
});

test.describe('the on-this-page check diagnoses malformed server HTML', {
  tag: '@cross-browser',
}, () => {
  test.use({ javaScriptEnabled: false });

  test('a link whose id exists nowhere is reported with its route and href', async ({ page }) => {
    const problems = await problemsAfter(page, TOKENS, (html) =>
      html.replace(
        '<a class="ds-nav-item" href="#color">',
        '<a class="ds-nav-item" href="#colour">',
      ),
    );
    expect(problems).toEqual([
      {
        route: TOKENS,
        href: '#colour',
        element: '<a href="#colour">color</a>',
        problem: 'no element has this id',
      },
    ]);
  });

  test('two elements sharing the id of a link are both reported', async ({ page }) => {
    const problems = await problemsAfter(page, TOKENS, (html) =>
      html.replace('<h2 id="spacing">', '<h2 id="color">'),
    );
    expect(problems).toContainEqual({
      route: TOKENS,
      href: '#color',
      element: '<h2 id="color"> <h2 id="color">',
      problem: '2 elements share this id',
    });
  });

  test('a link listed twice is reported once for the repeat', async ({ page }) => {
    const problems = await problemsAfter(page, TOKENS, (html) =>
      html.replace(
        '<li><a class="ds-nav-item" href="#color">Color</a></li>',
        '<li><a class="ds-nav-item" href="#color">Color</a></li><li><a class="ds-nav-item" href="#color">Color again</a></li>',
      ),
    );
    expect(problems).toEqual([
      {
        route: TOKENS,
        href: '#color',
        element: '<a href="#color">color again</a>',
        problem: 'the navigation lists this href twice',
      },
    ]);
  });

  test('a target that is a plain container with no heading is reported with its element', async ({
    page,
  }) => {
    const problems = await problemsAfter(page, TOKENS, (html) =>
      html.replace('<h2 id="color">Color</h2>', '<div id="color">Color</div>'),
    );
    expect(problems).toEqual([
      {
        route: TOKENS,
        href: '#color',
        element: '<div id="color">',
        problem: 'the target is not a heading and no heading names it',
      },
    ]);
  });

  test('a link that is not an in-page fragment is reported', async ({ page }) => {
    const problems = await problemsAfter(page, TOKENS, (html) =>
      html.replace(
        '<a class="ds-nav-item" href="#color">',
        '<a class="ds-nav-item" href="/tokens#color">',
      ),
    );
    expect(problems).toEqual([
      {
        route: TOKENS,
        href: '/tokens#color',
        element: '<a href="/tokens#color">color</a>',
        problem: 'the href is not an in-page fragment',
      },
    ]);
  });

  test('a page whose on-this-page navigation is gone is reported', async ({ page }) => {
    const problems = await problemsAfter(page, TOKENS, (html) =>
      html.replaceAll('aria-label="On this page"', 'aria-label="Elsewhere"'),
    );
    expect(problems).toEqual([
      { route: TOKENS, href: '', element: 'nav', problem: 'no navigation named "On this page"' },
    ]);
  });
});
