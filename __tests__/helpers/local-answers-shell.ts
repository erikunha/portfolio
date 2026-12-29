import { within } from '@testing-library/react';
import { act, createElement } from 'react';
import { flushMicrotasks, mountClient } from '@/__tests__/helpers/render';
import { SECTION_ID } from '@/content/section-registry';
import { shellResponses } from '@/content/shell-commands';
import { ShellCommand, shellUi } from '@/content/shell-ui';
import type { SiteLocale } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { InteractiveShellLazy } from '@/features/ask/ui/InteractiveShell/InteractiveShellLazy.client';
import { installMatchMedia } from '@/tests/support/match-media';

export async function mountShell(locale: SiteLocale) {
  installMatchMedia(() => false);
  const mounted = await mountClient(
    createElement(InteractiveShellLazy, {
      hostId: SECTION_ID.shell,
      locale,
      ui: shellUi[locale],
      chrome: shellChrome[locale],
      loadingLabel: 'loading',
    }),
  );
  const view = within(mounted.container);
  const input = await view.findByRole<HTMLInputElement>('textbox', {
    name: shellUi[locale].inputLabel,
  });
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  const run = async (command: string) => {
    await act(async () => {
      setValue?.call(input, command);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushMicrotasks();
  };
  return {
    run,
    unmount: mounted.unmount,
    log: view.getByRole('log', { name: shellUi[locale].outputLabel }),
  };
}

export const helpStart = (locale: SiteLocale) =>
  shellResponses[locale]
    .find((entry) => entry.commands.includes(ShellCommand.Help))
    ?.text.split('\n')[0] ?? '';

export const served = (locale: SiteLocale) => async () => Response.json(shellResponses[locale]);

export async function arrive(
  answer: { resolve: (response: Response) => void; promise: Promise<Response> },
  locale: SiteLocale,
) {
  await act(async () => {
    answer.resolve(Response.json(shellResponses[locale]));
    await answer.promise;
  });
  await flushMicrotasks();
}

export type MountedShell = Awaited<ReturnType<typeof mountShell>>;
