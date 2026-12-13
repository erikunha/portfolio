import AxeBuilder from '@axe-core/playwright';
import { VIEWPORTS } from '../e2e/_helpers/geometry';
import { revealDeferredContent } from '../e2e/_helpers/snapshot';
import { expect, test } from '../e2e/_helpers/test';

const REGION_RULE = 'region';
const LANDMARK_RULES = ['landmark-complementary-is-top-level', REGION_RULE];
const ROUTES = ['/', '/pt', '/design-system'];
const CHECKED_VIEWPORTS = { desktop: VIEWPORTS.DESKTOP, phone: VIEWPORTS.PHONE };

test.describe('every element sits in a top-level landmark (axe best practice)', () => {
  for (const [viewportName, viewport] of Object.entries(CHECKED_VIEWPORTS)) {
    for (const route of ROUTES) {
      test(`${route} at ${viewportName}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto(route);
        await revealDeferredContent(page);
        const results = await new AxeBuilder({ page }).withRules(LANDMARK_RULES).analyze();
        const judged = (id: string) =>
          [results.passes, results.violations, results.incomplete]
            .flat()
            .filter((rule) => rule.id === id)
            .reduce((nodes, rule) => nodes + rule.nodes.length, 0);
        const applied = [
          results.passes,
          results.violations,
          results.incomplete,
          results.inapplicable,
        ]
          .flat()
          .map((rule) => rule.id);
        expect(applied, 'every landmark rule must have run').toEqual(
          expect.arrayContaining(LANDMARK_RULES),
        );
        expect(judged(REGION_RULE), 'the region rule must have judged elements').toBeGreaterThan(0);
        expect(
          results.violations.map((violation) => ({
            id: violation.id,
            targets: violation.nodes.map((node) => node.target.join(' ')),
          })),
        ).toEqual([]);
      });
    }
  }
});
