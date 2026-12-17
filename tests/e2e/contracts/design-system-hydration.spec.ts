import { DS_NAV_ID } from '@/app/(en)/design-system/_components/ds-nav';
import { rewriteDocuments } from '@/tests/e2e/_helpers/document-rewrite';
import { expectHydratesCleanly } from '@/tests/e2e/_helpers/hydration-health';
import { expect, test } from '@/tests/e2e/_helpers/test';

const PATH = '/design-system/tokens';
const CONTROLS = ['header button', `#${DS_NAV_ID}`] as const;
const FAST_TIMEOUT_MS = 2_000;
const APPLICATION_SCRIPT = /<script[^>]*\ssrc="[^"]*"[^>]*><\/script>/g;
const MISMATCH_TEXT = 'Hydration failed because the server rendered HTML did not match the client.';

test.describe('the hydration check fails with its own cause', { tag: '@cross-browser' }, () => {
  test('a healthy page commits its controls and reports nothing', async ({ page }) => {
    await expectHydratesCleanly(page, PATH, CONTROLS);
  });

  test('a mismatch reported only to the console fails and quotes the console line', async ({
    page,
  }) => {
    await page.addInitScript((text) => {
      document.addEventListener('DOMContentLoaded', () => console.error(text));
    }, MISMATCH_TEXT);
    await expect(expectHydratesCleanly(page, PATH, CONTROLS)).rejects.toThrow(
      new RegExp(`${PATH}: React reported a hydration mismatch[\\s\\S]*console: ${MISMATCH_TEXT}`),
    );
  });

  test('a minified React error thrown past the console fails and names the page error', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => {
          throw new Error('Minified React error #418');
        }, 0);
      });
    });
    await expect(expectHydratesCleanly(page, PATH, CONTROLS)).rejects.toThrow(
      /pageerror: Minified React error #418/,
    );
  });

  test('a page whose application scripts never load fails naming the control and the silence', async ({
    page,
  }) => {
    await rewriteDocuments(page, (html) => html.replace(APPLICATION_SCRIPT, ''));
    await expect(
      expectHydratesCleanly(page, PATH, CONTROLS, { timeoutMs: FAST_TIMEOUT_MS }),
    ).rejects.toThrow(
      new RegExp(
        `${PATH}: header button never committed to React within ${FAST_TIMEOUT_MS} ms\\. React reported no error`,
      ),
    );
  });
});
