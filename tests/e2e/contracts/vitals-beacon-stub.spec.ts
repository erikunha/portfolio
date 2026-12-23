import { expect, test } from '@/tests/e2e/_helpers/test';
import { VITALS_STUB_STATUS } from '@/tests/e2e/_helpers/vitals-stub';

const VITALS_PATH = '/api/vitals';
const BEACON_TIMEOUT_MS = 20_000;

test.describe('the shared e2e fixture answers the vitals beacon itself', () => {
  test('the automated count beacon of a page gets the stub answer, never the server', async ({
    page,
  }) => {
    const answered = page.waitForResponse(
      (response) => new URL(response.url()).pathname === VITALS_PATH,
      { timeout: BEACON_TIMEOUT_MS },
    );

    await page.goto('/');
    const response = await answered;

    expect(response.status()).toBe(VITALS_STUB_STATUS);
    expect(response.headers()['x-request-id']).toBeUndefined();
  });
});
