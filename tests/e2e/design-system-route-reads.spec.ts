import { ALL_ROUTES, PASSIVE_READS, PILOT_PATHS } from './_helpers/design-system-reads';
import { rewriteDocuments } from './_helpers/document-rewrite';
import { expect, type Page, test } from './_helpers/test';

const TABLE_ROUTE = PILOT_PATHS[0] as string;
const PILOT_ROUTES = ALL_ROUTES.filter(({ path }) => PILOT_PATHS.includes(path));
const BREAKS = {
  'heading and page tree': (html: string) => html.replace('<h1>BUTTON</h1>', '<h1>BTN</h1>'),
  'current page and on-this-page list': (html: string) =>
    html.replaceAll('class="ds-nav-item" aria-current="page"', 'class="ds-nav-item"'),
  'on-this-page targets': (html: string) => html.replace('<h2 id="props">', '<h2 id="propz">'),
  'unique ids': (html: string) => html.replace('</main>', '<i id="main-content"></i></main>'),
} as const;

async function readEverything(page: Page, path: string): Promise<Record<string, string[]>> {
  const route = ALL_ROUTES.find((candidate) => candidate.path === path);
  if (!route) throw new Error(`${path} is not a design-system route`);
  await page.goto(path);
  const found: Record<string, string[]> = {};
  for (const [name, read] of PASSIVE_READS) found[name] = await read(page, route);
  return found;
}

const failing = (found: Record<string, string[]>) =>
  Object.entries(found)
    .filter(([, problems]) => problems.length > 0)
    .map(([name]) => name);

test.describe('two pilot routes read every passive property on one navigation', {
  tag: '@cross-browser',
}, () => {
  for (const route of PILOT_ROUTES) {
    test(`${route.path}: heading, current page, on-this-page targets and ids`, async ({ page }) => {
      await page.goto(route.path);
      for (const [name, read] of PASSIVE_READS) {
        await test.step(name, async () => {
          expect.soft(await read(page, route), `${route.path}: ${name}`).toEqual([]);
        });
      }
    });
  }

  test.describe('each controlled break is reported under its own property', () => {
    test.use({ javaScriptEnabled: false });

    for (const [property, rewrite] of Object.entries(BREAKS)) {
      test(`only "${property}" fails when that property breaks`, async ({ page }) => {
        await rewriteDocuments(page, rewrite);
        expect(failing(await readEverything(page, TABLE_ROUTE))).toEqual([property]);
      });
    }

    test('all four breaks together are all reported, none hides another', async ({ page }) => {
      await rewriteDocuments(page, (html) =>
        Object.values(BREAKS).reduce((current, rewrite) => rewrite(current), html),
      );
      expect(failing(await readEverything(page, TABLE_ROUTE))).toEqual(Object.keys(BREAKS));
    });
  });
});
