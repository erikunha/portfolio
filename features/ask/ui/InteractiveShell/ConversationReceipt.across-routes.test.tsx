import { act, render, screen } from '@testing-library/react';
import { Activity } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';
import { ConversationReceipt } from './ConversationReceipt.client';

const LOCALE = SITE_LOCALE.en;
const ui = shellUi[LOCALE];

describe('a forget that fails while the visitor is on another page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the failure and the retry when the visitor comes back', async () => {
    const releases: ((response: Response) => void)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => releases.push(resolve))),
    );
    const announce = vi.fn();
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <ConversationReceipt
          ui={ui}
          states={shellStates[LOCALE]}
          requestId="7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa"
          busy={false}
          announce={announce}
          onForgotten={vi.fn()}
        />
      </Activity>
    );
    const user = setupUser();
    const view = render(page('visible'));
    await user.click(screen.getByRole('button', { name: ui.forget }));
    screen.getByRole('button', { name: ui.forgetConfirm }).focus();
    await user.keyboard('{Enter}');

    await act(async () => view.rerender(page('hidden')));
    await act(async () => releases.shift()?.(Response.json({ ok: false }, { status: 500 })));
    await act(async () => view.rerender(page('visible')));

    expect(screen.getByRole('alert').textContent).toBe(ui.forgetFailed);
    expect(screen.getByRole('button', { name: ui.forgetRetry })).toBeVisible();
  });
});
