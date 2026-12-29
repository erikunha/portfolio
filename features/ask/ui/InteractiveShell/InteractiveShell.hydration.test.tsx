import { within } from '@testing-library/react';
import '@/__tests__/helpers/InteractiveShell.setup';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks, hydrateClient, type MountedClient } from '@/__tests__/helpers/render';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { InteractiveShell } from './InteractiveShell.client';

const TYPED_COMMAND = 'help me';

describe('InteractiveShell hydrating over a command the visitor already typed', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    vi.unstubAllGlobals();
  });

  it('adopts the typed command into its input state and hides the placeholder', async () => {
    mounted = await hydrateClient(
      createElement(InteractiveShell, {
        locale: SITE_LOCALE.en,
        ui: shellUi[SITE_LOCALE.en],
        chrome: shellChrome[SITE_LOCALE.en],
      }),
      (container) => {
        within(container).getByRole<HTMLInputElement>('textbox', {
          name: shellUi.en.inputLabel,
        }).value = TYPED_COMMAND;
      },
    );

    const input = within(mounted.container).getByRole<HTMLInputElement>('textbox', {
      name: shellUi.en.inputLabel,
    });
    expect(input).toHaveValue(TYPED_COMMAND);
    expect(
      mounted.container.querySelector('[data-testid="shell-placeholder"]'),
      'the placeholder still covers a command that was typed before hydration',
    ).toBeNull();
  });

  it('stops the idle typing under a caret that was there before hydration', async () => {
    mounted = await hydrateClient(
      createElement(InteractiveShell, {
        locale: SITE_LOCALE.en,
        ui: shellUi[SITE_LOCALE.en],
        chrome: shellChrome[SITE_LOCALE.en],
      }),
      (container) => {
        within(container)
          .getByRole<HTMLInputElement>('textbox', { name: shellUi.en.inputLabel })
          .focus();
      },
    );

    const view = within(mounted.container);
    expect(view.getByRole('textbox', { name: shellUi.en.inputLabel })).toHaveFocus();
    expect(
      view.getByText(shellUi.en.placeholder).nextSibling,
      'a typing cursor runs beside the hint while the input holds focus',
    ).toBeNull();
  });

  it('runs an Enter pressed before hydration once, from the submit React queued', async () => {
    const queue: unknown[] = [];
    const ask = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', ask);
    Object.defineProperty(document, '$$reactFormReplay', { value: queue, configurable: true });
    try {
      mounted = await hydrateClient(
        createElement(InteractiveShell, {
          locale: SITE_LOCALE.en,
          ui: shellUi[SITE_LOCALE.en],
          chrome: shellChrome[SITE_LOCALE.en],
        }),
        (container) => {
          const form = container.querySelector('form') as HTMLFormElement;
          const input = within(form).getByRole<HTMLInputElement>('textbox', {
            name: shellUi.en.inputLabel,
          });
          input.value = TYPED_COMMAND;
          queue.push(form, undefined, new FormData(form));
        },
      );
      await flushMicrotasks();

      const prompts = mounted.container.querySelectorAll('[data-kind="prompt"]');
      expect(
        prompts,
        'a submit queued before hydration replays exactly once instead of navigating or being dropped',
      ).toHaveLength(1);
      expect(prompts[0]?.textContent).toContain(TYPED_COMMAND);
      expect(ask).toHaveBeenCalledExactlyOnceWith('/api/ask', expect.anything());
    } finally {
      Reflect.deleteProperty(document, '$$reactFormReplay');
    }
  });
});
