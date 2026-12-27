import { within } from '@testing-library/react';
import { act, createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { shellResponses } from '@/content/shell-commands';
import { ShellCommand, shellAnswersPath, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { installMatchMedia } from '@/tests/support/match-media';
import { InteractiveShellLazy } from './InteractiveShellLazy.client';

let mounted: MountedClient | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

async function mountShell(locale: SiteLocale) {
  installMatchMedia(() => false);
  mounted = await mountClient(
    createElement(InteractiveShellLazy, {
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
  const form = mounted.container.querySelector<HTMLFormElement>('form');
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  const run = async (command: string) => {
    await act(async () => {
      setValue?.call(input, command);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  };
  return { run, log: view.getByRole('log', { name: shellUi[locale].outputLabel }) };
}

const helpStart = (locale: SiteLocale) =>
  shellResponses[locale]
    .find((entry) => entry.commands.includes(ShellCommand.Help))
    ?.text.split('\n')[0] ?? '';

describe('local answers', () => {
  it('are fetched while the page is idle, so help still answers once offline', async () => {
    const locale = SITE_LOCALE.en;
    const request = vi.fn(async () => Response.json(shellResponses[locale]));
    vi.stubGlobal('fetch', request);
    const shell = await mountShell(locale);
    await vi.waitFor(() => expect(request.mock.calls).toEqual([[shellAnswersPath(locale)]]));
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));

    await shell.run(ShellCommand.Help);

    expect(shell.log.textContent).toContain(helpStart(locale));
  });

  it('that arrive after clear are not printed', async () => {
    const locale = SITE_LOCALE.pt;
    const answer = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', () => answer.promise);
    const shell = await mountShell(locale);
    await shell.run(ShellCommand.Help);
    await shell.run(ShellCommand.Clear);

    await act(async () => {
      answer.resolve(Response.json(shellResponses[locale]));
      await answer.promise;
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve)));

    expect(helpStart(locale)).not.toBe('');
    expect(shell.log.textContent).toContain(shellUi[locale].welcome);
    expect(shell.log.textContent).not.toContain(helpStart(locale));
  });
});
