import {
  CONTACT_FORM_SELECTOR,
  clickSend,
  expectOneContactPost,
  fillVisitorMessage,
  holdContactFormChunk,
  openContactFromMenu,
  trackContactPosts,
  VISITOR,
} from '@/tests/e2e/_helpers/contact-journey';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { installCommitOracle, isNodeCommitted } from '@/tests/e2e/_helpers/react-commit-oracle';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { expect, test } from '@/tests/e2e/_helpers/test';

const SENT_AFTER_COMMIT_TIMEOUT_MS = 15_000;
const DELIVERED_TITLE = '✓ message delivered';
const SUCCESS_TEST_ID = 'contact-success';

test.describe('a send click before the contact form commits is not lost', () => {
  test.afterEach(({ page }) => drainRoutes(page));

  test('one click while the form chunk is held sends once and reaches the success state', {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await installCommitOracle(page);
    const formChunk = Promise.withResolvers<void>();
    const heldChunks = await holdContactFormChunk(page, formChunk.promise);
    let sent: Record<string, string> | null = null;
    page.on('request', (request) => {
      if (request.url().endsWith('/api/contact') && request.method() === 'POST') {
        sent = request.postDataJSON();
      }
    });
    const posts = trackContactPosts(page);
    await installMockBackend(page, { contact: 'happy', log: 'accept' });
    try {
      await page.goto('/');

      const form = await openContactFromMenu(page);
      await expect(form).toBeVisible();
      await fillVisitorMessage(form);
      expect(
        await isNodeCommitted(page, CONTACT_FORM_SELECTOR),
        'the form committed before its chunk was released, so this run proves nothing',
      ).toBe(false);
      await clickSend(form);
    } finally {
      formChunk.resolve();
    }

    await expectOneContactPost(posts, SENT_AFTER_COMMIT_TIMEOUT_MS);
    await expect(page.getByTestId(SUCCESS_TEST_ID)).toContainText(DELIVERED_TITLE, {
      timeout: SENT_AFTER_COMMIT_TIMEOUT_MS,
    });
    expect(heldChunks(), 'no chunk carried the form, so nothing was held').toBeGreaterThan(0);
    expect(posts(), 'the replayed click sends exactly once').toBe(1);
    expect(sent, 'the replayed send carries the typed fields').toMatchObject({
      name: VISITOR.name,
      email: VISITOR.email,
      message: VISITOR.message,
    });
  });
});
