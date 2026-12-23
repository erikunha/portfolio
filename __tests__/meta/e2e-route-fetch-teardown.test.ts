import { expect, test } from 'vitest';
import { readE2eSpecs } from '@/__tests__/helpers/e2e-spec-sources';
import { E2E_SPEC_FLOOR } from '@/__tests__/helpers/e2e-specs';

const FETCHING_HANDLER = /\broute\.fetch\(/;
const DRAINS_ROUTES = /\bdrainRoutes\(/;

test('the scan reaches every e2e spec, at any depth', () => {
  expect(
    readE2eSpecs().length,
    'the scan found fewer specs than tests/e2e holds, so it checks fewer and passes',
  ).toBeGreaterThanOrEqual(E2E_SPEC_FLOOR);
});

test('every e2e spec whose route handler calls route.fetch drains its routes before teardown', () => {
  const offenders = readE2eSpecs()
    .filter(({ source }) => FETCHING_HANDLER.test(source))
    .filter(({ source }) => !DRAINS_ROUTES.test(source))
    .map(({ file }) => file);
  expect(
    offenders,
    'a route handler awaiting route.fetch() that is still in flight when the test ends rejects with "route.fetch: Test ended" and Playwright charges it to whichever test runs next in the worker, so an unrelated spec flakes. Call drainRoutes(page or context) from tests/e2e/_helpers/routes.ts in afterEach (or before closing the context).',
  ).toEqual([]);
});
