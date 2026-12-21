import { contactCopy } from '@/content/contact-copy';
import {
  CONTACT_FORM_SELECTOR,
  clickSend,
  expectOneContactPost,
  fillVisitorMessage,
  holdContactFormChunk,
  trackContactPosts,
  VISITOR,
} from '@/tests/e2e/_helpers/contact-journey';
import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { installMockBackend, type MockState } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { installCommitOracle, isNodeCommitted } from '@/tests/e2e/_helpers/react-commit-oracle';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { revealDeferredContent } from '@/tests/e2e/_helpers/snapshot';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const FIXED_NOW = new Date('2026-11-02T15:00:00Z');
const BERLIN = 'Europe/Berlin';
const EN_US = 'en-US';
const VIEWPORT = { width: WIDTH.DESKTOP, height: 900 };
const SCROLL_MARGIN_PX = 100;
const ISLAND_READY_TIMEOUT_MS = 20_000;
const SENT_AFTER_COMMIT_TIMEOUT_MS = 15_000;
const PROPOSED_LINE = /Would a call at .*\(Berlin\).* for you in São Paulo\./;
const LINE_START = /Would a call at/g;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const TYPED_THEN_LINE = new RegExp(
  `^${VISITOR.message.replace(REGEX_SPECIAL, String.raw`\$&`)}\\n${PROPOSED_LINE.source}$`,
);
const MESSAGE_FIELD = 'textarea[name="message"]';
const { propose } = contactCopy.en.timezone;
const { form: formCopy, errors } = contactCopy.en;

type ContactPost = { message: string };

function trackContactBodies(page: Page): () => ContactPost[] {
  const bodies: ContactPost[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/contact') && request.method() === 'POST') {
      bodies.push(request.postDataJSON() as ContactPost);
    }
  });
  return () => bodies;
}

async function openContactSection(page: Page): Promise<void> {
  await page.setViewportSize(VIEWPORT);
  await page.goto('/', { waitUntil: 'commit' });
  await page.locator('.contact-timezone').waitFor({ state: 'attached' });
  await revealDeferredContent(page);
  await page.evaluate(
    (margin) =>
      window.scrollTo(
        0,
        (document.querySelector('.contact-timezone') as HTMLElement).getBoundingClientRect().top +
          window.scrollY -
          margin,
      ),
    SCROLL_MARGIN_PX,
  );
}

const proposeButton = (page: Page) =>
  page.getByTestId('contact-timezone').getByRole('button', { name: propose.label });

const proposedNotice = (page: Page) => page.getByTestId('ctz-proposed');

const RENDER_FRAMES = 2;

async function settleFrames(page: Page): Promise<void> {
  await page.evaluate(async (frames) => {
    for (let frame = 0; frame < frames; frame++) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
  }, RENDER_FRAMES);
}

function occurrences(text: string): number {
  return text.match(LINE_START)?.length ?? 0;
}

test.describe('a time proposed from the timezone panel reaches the contact message', {
  tag: '@cross-browser',
}, () => {
  // The journeys test the form and the panel, not paint cost: one device pixel per CSS pixel and
  // frozen motion keep software-rendered WebKit inside the test timeout.
  test.use({ timezoneId: BERLIN, locale: EN_US, deviceScaleFactor: 1 });

  test.beforeEach(async ({ page }) => {
    await freezeMotion(page);
    await page.clock.setFixedTime(FIXED_NOW);
  });

  test.afterEach(({ page }) => drainRoutes(page));

  test('proposed before the form commits, it joins the typed text and is sent once', async ({
    page,
  }) => {
    await installCommitOracle(page);
    const released = Promise.withResolvers<void>();
    const heldChunks = await holdContactFormChunk(page, released.promise);
    await installMockBackend(page, { contact: 'happy', log: 'accept' });
    const posts = trackContactPosts(page);
    const bodies = trackContactBodies(page);
    try {
      await openContactSection(page);
      await expect(proposeButton(page)).toBeVisible({ timeout: ISLAND_READY_TIMEOUT_MS });
      await page.locator(MESSAGE_FIELD).fill(VISITOR.message);
      expect(
        await isNodeCommitted(page, CONTACT_FORM_SELECTOR),
        'the form committed before its chunk was released, so this run proves nothing',
      ).toBe(false);

      await proposeButton(page).click();
      await expect(proposedNotice(page)).toBeVisible();
    } finally {
      released.resolve();
    }
    await waitForHydration(page, CONTACT_FORM_SELECTOR);

    const field = page.locator(MESSAGE_FIELD);
    await expect(field).toHaveValue(TYPED_THEN_LINE);
    expect(heldChunks(), 'no chunk carried the form, so nothing was held').toBeGreaterThan(0);

    const form = page.locator(CONTACT_FORM_SELECTOR);
    await form.getByLabel('$ name:').fill(VISITOR.name);
    await form.getByLabel('$ email:').fill(VISITOR.email);
    await clickSend(form);
    await expectOneContactPost(posts, SENT_AFTER_COMMIT_TIMEOUT_MS);
    const [sent] = bodies();
    expect(sent?.message).toMatch(TYPED_THEN_LINE);
    expect(occurrences(sent?.message ?? '')).toBe(1);
  });

  test('proposed by keyboard while the message is sending, it stays out of the send and the button is locked', async ({
    page,
  }) => {
    const reply = Promise.withResolvers<void>();
    await installMockBackend(
      page,
      { contact: 'happy', log: 'accept' },
      { contactHold: reply.promise },
    );
    const bodies = trackContactBodies(page);
    try {
      await openContactSection(page);
      const form = page.locator(CONTACT_FORM_SELECTOR);
      await waitForHydration(page, CONTACT_FORM_SELECTOR);
      await expect(proposeButton(page)).toBeVisible({ timeout: ISLAND_READY_TIMEOUT_MS });
      await fillVisitorMessage(form);
      await clickSend(form);
      await expect(form.getByTestId('contact-status')).toHaveText(formCopy.sending);

      await expect(proposeButton(page)).toHaveAttribute('aria-disabled', 'true');
      await proposeButton(page).focus();
      await page.keyboard.press('Enter');
      await settleFrames(page);

      await expect(proposedNotice(page)).toHaveCount(0);
      await expect(page.locator(MESSAGE_FIELD)).toHaveValue(VISITOR.message);
    } finally {
      reply.resolve();
    }

    await expect(page.getByTestId('contact-success')).toBeVisible();
    const [sent] = bodies();
    expect(sent?.message, 'the send carries the typed text and no proposed line').toBe(
      VISITOR.message,
    );
  });

  test('proposed after a failed send, it is added once and the resend carries it', async ({
    page,
  }) => {
    const state: MockState = { contact: 'storage-unavailable', log: 'accept' };
    await installMockBackend(page, state);
    const posts = trackContactPosts(page);
    const bodies = trackContactBodies(page);
    await openContactSection(page);
    const form = page.locator(CONTACT_FORM_SELECTOR);
    await waitForHydration(page, CONTACT_FORM_SELECTOR);
    await expect(proposeButton(page)).toBeVisible({ timeout: ISLAND_READY_TIMEOUT_MS });
    await fillVisitorMessage(form);
    await clickSend(form);
    await expect(form.getByRole('alert')).toContainText(errors.storageUnavailable);
    await expectOneContactPost(posts);

    await expect(proposeButton(page)).toHaveAttribute('aria-disabled', 'false');
    await proposeButton(page).click();
    await expect(proposedNotice(page)).toBeVisible();
    await expect(page.locator(MESSAGE_FIELD)).toHaveValue(TYPED_THEN_LINE);

    state.contact = 'happy';
    await clickSend(form);
    await expect(page.getByTestId('contact-success')).toBeVisible();
    expect(bodies()).toHaveLength(2);
    const [failed, resent] = bodies();
    expect(failed?.message, 'the failed send carried the typed text only').toBe(VISITOR.message);
    expect(resent?.message).toMatch(TYPED_THEN_LINE);
    expect(occurrences(resent?.message ?? '')).toBe(1);
  });
});
