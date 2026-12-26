import { contactCopy } from '@/content/contact-copy';
import { linksContent } from '@/content/links';
import {
  expectOneContactPost,
  openContactFromMenu,
  sendVisitorMessage,
  trackContactPosts,
} from '@/tests/e2e/_helpers/contact-journey';
import { installMockBackend, UUID_V4 } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, test } from '@/tests/e2e/_helpers/test';

// The journeys test the delivery outcome, not paint cost: one device pixel per CSS pixel and frozen
// motion keep software-rendered WebKit inside the test timeout.
test.use({ deviceScaleFactor: 1 });

test.beforeEach(({ page }) => freezeMotion(page));

for (const state of ['queued', 'happy'] as const) {
  test(`contact delivery: ${state}`, { tag: '@cross-browser' }, async ({ page }) => {
    const { contact } = await installMockBackend(page, { contact: state, log: 'accept' });
    const posts = trackContactPosts(page);
    await page.goto('/');
    const form = await openContactFromMenu(page);
    await sendVisitorMessage(form);
    await expectOneContactPost(posts);

    if (state === 'queued') {
      const queued = page.getByTestId('contact-queued');
      await expect(queued).toBeVisible();
      await expect(queued).toHaveAttribute('role', 'status');
      await expect(queued).toContainText('~ saved, send not confirmed');
      await expect(queued).toContainText(contactCopy.en.queued.message);
      const [attemptId] = contact.requestIds();
      expect(attemptId, 'the mock answered the one attempt with its own request id').toMatch(
        UUID_V4,
      );
      await expect(queued).not.toContainText(attemptId ?? '');
      const linkedIn = queued.getByRole('link', { name: /message on LinkedIn/ });
      await expect(linkedIn).toHaveAttribute(
        'href',
        linksContent.pills.find((pill) => pill.id === 'linkedin')?.href ?? '',
      );
      await expect(page.getByTestId('contact-success')).toHaveCount(0);
    } else {
      await expect(page.getByTestId('contact-success')).toContainText('✓ message sent');
      await expect(page.getByTestId('contact-success')).toContainText(
        'Reply within 2 working days',
      );
      await expect(page.getByTestId('contact-queued')).toHaveCount(0);
    }
    await expect(form).toHaveCount(0);
    expect(posts(), 'the journey sends exactly one message').toBe(1);
  });
}
