import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHELL_LIMITS, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { InteractiveShell } from './InteractiveShell.client';

const LOCALE = SITE_LOCALE.en;
const QUESTION = 'slow question';

describe('a history key that changes nothing during a request', () => {
  const field = () => screen.getByRole<HTMLInputElement>('textbox');

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
      ),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function ask() {
    render(<InteractiveShell locale={LOCALE} ui={shellUi[LOCALE]} chrome={shellChrome[LOCALE]} />);
    const user = setupUser();
    await user.type(field(), `${QUESTION}{Enter}`);
    return user;
  }

  it.each([
    [
      'stopped',
      async (user: ReturnType<typeof setupUser>) => {
        await user.keyboard('{Escape}');
      },
    ],
    [
      'timed out',
      async () => {
        await act(() => vi.advanceTimersByTimeAsync(SHELL_LIMITS.requestTimeoutMs));
      },
    ],
  ])('still brings the question back when the request is %s', async (_case, end) => {
    const user = await ask();
    await user.type(field(), '{ArrowDown}');
    expect(field().value).toBe('');

    await end(user);

    expect(field().value).toBe(QUESTION);
  });
});
