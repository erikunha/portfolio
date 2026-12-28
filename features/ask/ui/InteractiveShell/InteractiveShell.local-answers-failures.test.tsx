import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  arrive,
  helpStart,
  type MountedShell,
  mountShell,
  served,
} from '@/__tests__/helpers/local-answers-shell';
import { flushMicrotasks } from '@/__tests__/helpers/render';
import { ShellCommand, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';

let mounted: MountedShell | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const open = async (locale: SiteLocale) => {
  mounted = await mountShell(locale);
  return mounted;
};

describe('local answers that do not arrive in time', () => {
  it('that never arrive end in the same error line after a time limit', async () => {
    const locale = SITE_LOCALE.pt;
    const limit = new AbortController();
    const timeLimit = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    vi.stubGlobal(
      'fetch',
      (_path: string, { signal }: RequestInit = {}) =>
        new Promise<Response>((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    const shell = await open(locale);
    await shell.run(ShellCommand.Help);
    expect(shell.log.textContent).not.toContain(shellStates[locale].answersUnavailable);

    await act(async () => limit.abort());
    await flushMicrotasks();

    expect(shell.log.textContent).toContain(shellStates[locale].answersUnavailable);
    expect(timeLimit.mock.calls[0]?.[0]).toBeGreaterThan(0);
  });

  it('that fail print the error line, and are asked for again on the next run', async () => {
    const locale = SITE_LOCALE.pt;
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    const shell = await open(locale);

    await shell.run(ShellCommand.Help);
    expect(shell.log.textContent).toContain(shellStates[locale].answersUnavailable);
    vi.stubGlobal('fetch', served(locale));
    await shell.run(ShellCommand.Help);

    expect(shell.log.textContent).toContain(helpStart(locale));
  });

  it('that arrive late are printed under their own command, above the newer one', async () => {
    const locale = SITE_LOCALE.en;
    const answer = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', () => answer.promise);
    const shell = await open(locale);
    await shell.run(ShellCommand.Help);
    await shell.run(ShellCommand.WhoIs);

    await arrive(answer, locale);

    expect(shell.log.textContent).toContain(helpStart(locale));
    const printed = shell.log.textContent ?? '';
    const newer = `${shellUi[locale].prompt} ${ShellCommand.WhoIs}`;
    expect(printed).toContain(newer);
    expect(printed.indexOf(helpStart(locale))).toBeLessThan(printed.lastIndexOf(newer));
  });
});
