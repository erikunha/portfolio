import { claimFailures } from '@/__tests__/helpers/page-claims';
import { RENDERED_ROUTES, RETIRED_CLAIMS } from '@/__tests__/helpers/retired-claims';
import type { CityFile } from '@/features/home/github/model/city-snapshot';
import { expect, test } from '@/tests/e2e/_helpers/test';

test.describe('retired claims stay out of every rendered route', () => {
  for (const route of RENDERED_ROUTES) {
    test(`${route} serves none of the retired claims`, async ({ request }) => {
      const response = await request.get(route);
      expect(response.status(), `${route} must render`).toBe(200);
      const { items } = (await (await request.get('/city.json')).json()) as CityFile;
      const titles = items.flatMap((item) => item[5] ?? []);
      expect(claimFailures(await response.text(), titles, RETIRED_CLAIMS), route).toEqual([]);
    });
  }
});
