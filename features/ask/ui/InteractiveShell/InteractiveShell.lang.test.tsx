import { within } from '@testing-library/react';
import '@/__tests__/helpers/InteractiveShell.setup';
import { act, createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { shellResponses } from '@/content/shell-commands';
import { ShellCommand, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';

let mounted: MountedClient | undefined;

afterEach(() => {
  mounted?.unmount();
  vi.unstubAllGlobals();
  mounted = undefined;
});

async function runLocalCommand(locale: SiteLocale, command: string): Promise<HTMLElement> {
  const { InteractiveShell } = await import('./InteractiveShell.client');
  mounted = await mountClient(
    createElement(InteractiveShell, {
      locale,
      ui: shellUi[locale],
      chrome: shellChrome[locale],
    }),
  );
  const input = within(mounted.container).getByRole<HTMLInputElement>('textbox', {
    name: shellUi[locale].inputLabel,
  });
  const form = mounted.container.querySelector<HTMLFormElement>('form');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    if (input && setter) setter.call(input, command);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  return mounted.container;
}

describe('shell local answers are in the page language', () => {
  it.each(Object.values(SITE_LOCALE))(
    'answers help on the %s page with that language and no lang override',
    async (locale) => {
      const container = await runLocalCommand(locale, ShellCommand.Help);
      const help = shellResponses[locale].find((entry) =>
        entry.commands.includes(ShellCommand.Help),
      );
      const response = within(container).getByText(help?.text.slice(0, 20) ?? '', { exact: false });
      expect(response.getAttribute('lang')).toBeNull();
    },
  );

  it('keeps the typed command as written, outside translation', async () => {
    const container = await runLocalCommand(SITE_LOCALE.pt, ShellCommand.Help);
    const log = within(container).getByRole('log', { name: shellUi.pt.outputLabel });
    const prompt = within(log).getByText(`${shellUi.pt.prompt} ${ShellCommand.Help}`);
    const welcome = within(log).getByText(shellUi.pt.welcome);
    expect(prompt.getAttribute('translate')).toBe('no');
    expect(welcome.getAttribute('translate')).toBeNull();
    expect(welcome.hasAttribute('lang')).toBe(false);
  });
});
