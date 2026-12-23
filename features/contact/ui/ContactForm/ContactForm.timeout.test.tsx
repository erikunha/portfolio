import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { ContactForm } from './ContactForm.client';
import { messageStore } from './messageStore';

const LOCALE = SITE_LOCALE.en;
const HUNG_REQUEST_MS = 60_000;

function stallUntilAborted(init?: RequestInit): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () =>
      reject(new DOMException('The operation was aborted.', 'AbortError')),
    );
  });
}

describe('contact requests give up on a stalled connection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
  });

  afterEach(() => {
    cleanup();

    messageStore.reset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('ends a send that never answers with the failed-send alert and a usable form', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => stallUntilAborted(init)),
    );
    const user = setupUser();
    const copy = contactCopy[LOCALE];
    render(<ContactForm copy={copy} chrome={contactChrome[LOCALE]} />);
    const name = screen.getByRole('textbox', { name: copy.form.nameLabel });
    await user.type(name, 'Ada');
    await user.type(screen.getByRole('textbox', { name: copy.form.emailLabel }), 'ada@example.com');
    await user.type(
      screen.getByRole('textbox', { name: copy.form.messageLabel }),
      'A platform engineering opportunity.',
    );
    const form = name.closest('form');
    await user.click(screen.getByRole('button', { name: copy.form.submit }));
    expect(form).toHaveAttribute('aria-busy', 'true');

    await waitFor(
      () => {
        expect(
          screen.getByRole('alert'),
          'a send with no answer must surface the failed-send alert, not "sending" forever',
        ).toBeVisible();
      },
      { interval: HUNG_REQUEST_MS, timeout: HUNG_REQUEST_MS + 1000 },
    );

    expect(form).toHaveAttribute('aria-busy', 'false');
    expect(name, 'the fields must unlock so the visitor can retry').not.toHaveAttribute('readonly');
  });
});
