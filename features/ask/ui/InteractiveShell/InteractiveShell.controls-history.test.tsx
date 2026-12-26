import { within } from '@testing-library/react';
import { act } from 'react';
import { describe, expect, vi } from 'vitest';
import {
  CAP_TEST_TIMEOUT_MS,
  mobileViewport,
  setup,
  shellInput,
  streamingResponse,
  submitQuestion,
} from '@/__tests__/helpers/InteractiveShell.setup';
import { it } from '@/__tests__/helpers/settled-it';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';

describe('InteractiveShell r106 controls', () => {
  const { renderShell, unmount } = setup();
  it('does not fabricate a reference when the response has no header', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => streamingResponse(['answer'])),
    );
    const container = await renderShell();
    await submitQuestion(container, 'without a reference');
    expect(within(container).queryByTestId('shell-receipt')).toBeNull();
    expect(within(container).getByRole('status').textContent).toContain('answer complete');
  });

  it('recalls commands with arrows and restores the unsent draft without intercepting modifiers', async () => {
    const container = await renderShell();
    await submitQuestion(container, 'help');
    await submitQuestion(container, 'whois');
    const input = shellInput(container);
    const user = setupUser();
    await user.type(input, 'unsent draft');
    await user.keyboard('{Control>}{ArrowUp}{/Control}');
    expect(input).toHaveValue('unsent draft');
    await user.keyboard('{ArrowUp}');
    expect(input).toHaveValue('whois');
    await user.keyboard('{ArrowUp}');
    expect(input).toHaveValue('help');
    await user.keyboard('{ArrowDown}');
    expect(input).toHaveValue('whois');
    await user.keyboard('{ArrowDown}');
    expect(input).toHaveValue('unsent draft');
  });

  it.each([false, true])(
    'provides one toolbar tab stop, wraparound, Home/End and focus return, mobile=%s',
    async (mobile) => {
      mobileViewport.value = mobile;
      const container = await renderShell();
      const user = setupUser();
      const toolbar = within(container).getByRole('toolbar', { name: shellUi.en.toolbarLabel });
      const buttons = within(toolbar).getAllByRole('button');
      expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1);
      const first = buttons[0] as HTMLButtonElement;
      act(() => first.focus());
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(buttons.at(-1));
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(buttons[0]);
      await user.keyboard('{End}');
      expect(document.activeElement).toBe(buttons.at(-1));
      await user.keyboard('{Home}');
      expect(document.activeElement).toBe(buttons[0]);
      await user.click(first);
      expect(document.activeElement).toBe(shellInput(container));
      expect(shellInput(container)).toHaveValue('help');
      expect(within(container).getByRole('status').textContent).not.toContain('Command complete');
      expect(within(container).getByRole('log').textContent).not.toContain(
        'erik@portfolio:~$ help',
      );
    },
  );

  it(
    'caps rendered lines and command recall, and announces clear',
    async () => {
      const CHEAP_COMMAND = 'whoami';
      const { SHELL_LIMITS } = await import('@/content/shell-ui');
      const container = await renderShell();
      await submitQuestion(container, 'whois');
      for (let index = 0; index < SHELL_LIMITS.commandHistory; index++) {
        await submitQuestion(container, CHEAP_COMMAND);
      }
      const user = setupUser();
      await user.click(shellInput(container));
      for (let index = 0; index <= SHELL_LIMITS.commandHistory; index++) {
        await user.keyboard('{ArrowUp}');
      }
      expect(shellInput(container)).toHaveValue(CHEAP_COMMAND);
      expect(within(container).getByRole('log').children.length).toBeLessThanOrEqual(50);
      await submitQuestion(container, 'clear');
      expect(within(container).getByRole('log').children.length).toBe(1);
      expect(within(container).getByRole('status').textContent).toContain('log cleared');
    },
    CAP_TEST_TIMEOUT_MS,
  );

  it('aborts the request and cancels its reader when unmounted', async () => {
    let signal: AbortSignal | undefined;
    const cancel = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init: RequestInit) => {
        signal = init.signal as AbortSignal;
        return new Response(new ReadableStream({ cancel }));
      }),
    );
    const container = await renderShell();
    await submitQuestion(container, 'pending');
    unmount();
    expect(signal?.aborted).toBe(true);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('describes the input with the accuracy notice and validates all shell UI copy with Zod', async () => {
    const { ShellUiSchema } = await import('@/content/shell-ui.schema');
    // both locale copies validate, and both carry the same key set
    for (const locale of ['en', 'pt'] as const) {
      expect(ShellUiSchema.safeParse(shellUi[locale]).success).toBe(true);
      expect(ShellUiSchema.safeParse({ ...shellUi[locale], stopPill: '' }).success).toBe(false);
    }
    expect(Object.keys(shellUi.en)).toEqual(Object.keys(shellUi.pt));
    expect(Object.keys(shellUi[SITE_LOCALE.en])).not.toContain('copyLabel');
    expect(Object.keys(ShellUiSchema.shape)).not.toContain('copyLabel');
    const container = await renderShell();
    expect(shellInput(container)).toHaveAccessibleDescription(
      expect.stringContaining('can be wrong'),
    );
  });
});
