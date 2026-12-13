import type { Page } from '@playwright/test';
import { askErrors } from '../../../content/ask-errors';
import { profile } from '../../../content/profile';
import { SITE_LOCALE, type SiteLocale } from '../../../content/site-locale';
import { STREAM_ERR_SENTINEL } from '../../../lib/stream-protocol';

export const MOCK_ASK_ANSWER = `Erik is a ${profile.title} with 8+ years of experience.`;

export type AskMockState = {
  ask?:
    | 'happy'
    | 'kill-switch'
    | 'rate-limit'
    | 'budget-exhausted'
    | 'budget-daily'
    | 'stream-error'
    | 'server-error'
    | 'network-error';
  locale?: SiteLocale;
};

const EN = askErrors[SITE_LOCALE.en];

export async function installAskMock(page: Page, state: AskMockState = {}): Promise<void> {
  const copy = state.locale ? askErrors[state.locale] : EN;
  await page.route('**/api/ask', async (route) => {
    const s = state.ask;

    if (s === 'network-error') {
      await route.abort('failed');
      return;
    }

    if (s === 'server-error') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        headers: { 'X-Request-Id': 'server-error-request-id' },
        body: JSON.stringify({}),
      });
      return;
    }

    if (s === 'kill-switch') {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: copy.unavailable }),
      });
      return;
    }

    if (s === 'rate-limit') {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({ error: copy.rateLimited }),
      });
      return;
    }

    if (s === 'budget-exhausted') {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: copy.budget }),
      });
      return;
    }

    if (s === 'budget-daily') {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: copy.budgetDaily }),
      });
      return;
    }

    if (s === 'stream-error') {
      const body = `${STREAM_ERR_SENTINEL}${copy.interrupted}`;
      await route.fulfill({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        headers: { 'X-Request-Id': crypto.randomUUID() },
        body,
      });
      return;
    }

    if (s === 'happy') {
      await route.fulfill({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        headers: { 'X-Request-Id': 'test-request-id-abc123' },
        body: MOCK_ASK_ANSWER,
      });
      return;
    }

    throw new Error(`installMockBackend: no mock configured for ask state "${String(s)}"`);
  });
}
