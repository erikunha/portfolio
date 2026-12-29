import {
  AXE_PROFILE_TAGS,
  scanAxeProfile,
  scanLabelInName,
  scanLandmarks,
} from '../e2e/_helpers/axe-profile';
import { expect, test } from '../e2e/_helpers/test';

interface Seed {
  rule: string;
  head: string;
  main: string;
}

const SEEDS: Record<string, Seed> = {
  wcag2a: { rule: 'image-alt', head: '', main: '<img src="data:," width="100" height="100">' },
  wcag2aa: {
    rule: 'meta-viewport',
    head: '<meta name="viewport" content="width=device-width, user-scalable=no">',
    main: '',
  },
  wcag21aa: {
    rule: 'autocomplete-valid',
    head: '',
    main: '<label>Name <input type="text" autocomplete="banana" style="height: 48px"></label>',
  },
  wcag22aa: {
    rule: 'target-size',
    head: '<style>button { width: 8px; height: 8px; padding: 0; margin: 0 }</style>',
    main: '<button type="button" aria-label="One"></button><button type="button" aria-label="Two"></button>',
  },
};

const documentWith = ({ head, main }: Seed): string => `<!doctype html>
<html lang="en">
  <head><title>Seeded violation</title>${head}</head>
  <body><main><h1>Seeded violation</h1>${main}</main></body>
</html>`;

test('each tag of the axe profile has one seeded violation, and no seed lacks a tag', () => {
  expect(Object.keys(SEEDS).sort()).toEqual([...AXE_PROFILE_TAGS].sort());
});

for (const [tag, seed] of Object.entries(SEEDS)) {
  test(`the axe scan reports the violation seeded for ${tag}`, async ({ page }) => {
    await page.setContent(documentWith(seed));
    const results = await scanAxeProfile(page);

    expect(results.violations.map((violation) => violation.id)).toEqual([seed.rule]);
    expect(results.violations[0]?.tags.filter((name) => AXE_PROFILE_TAGS.includes(name))).toEqual([
      tag,
    ]);
  });
}

test('the axe scan reads the contrast of a fading text once the fade has ended', async ({
  page,
}) => {
  await page.setContent(
    documentWith({
      rule: '',
      head: '<style>p { color: #000; background: #fff; transition: color 1s linear; @starting-style { color: #fff } }</style>',
      main: '<p>Text that fades in</p>',
    }),
  );
  const results = await scanAxeProfile(page);

  expect(results.violations.map((violation) => violation.id)).toEqual([]);
  expect(results.passes.map((pass) => pass.id)).toContain('color-contrast');
});

test('the label in name scan reports a name that drops the visible label', async ({ page }) => {
  await page.setContent(
    documentWith({
      rule: 'label-content-name-mismatch',
      head: '',
      main: '<button type="button" aria-label="Dismiss" style="height: 48px">Send message</button>',
    }),
  );
  const results = await scanLabelInName(page);

  expect(results.violations.map((violation) => violation.id)).toEqual([
    'label-content-name-mismatch',
  ]);
});

test('the landmark scan reports each rule it runs', async ({ page }) => {
  await page.setContent(
    documentWith({
      rule: '',
      head: '',
      main: '</main><nav aria-label="Seeded"><aside aria-label="Nested"><p>nested</p></aside></nav><p>outside every landmark</p><main>',
    }),
  );
  const results = await scanLandmarks(page);

  expect(results.violations.map((violation) => violation.id).sort()).toEqual([
    'landmark-complementary-is-top-level',
    'region',
  ]);
});
