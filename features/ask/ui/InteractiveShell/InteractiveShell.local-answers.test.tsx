import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  arrive,
  helpStart,
  type MountedShell,
  mountShell,
  served,
} from '@/__tests__/helpers/local-answers-shell';
import { shellAnswersPath } from '@/content/shell-answers-path';
import { ShellCommand, shellUi } from '@/content/shell-ui';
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

describe('local answers', () => {
  it('are fetched while the page is idle, so help still answers once offline', async () => {
    const locale = SITE_LOCALE.en;
    const request = vi.fn(served(locale));
    vi.stubGlobal('fetch', request);
    const shell = await open(locale);
    await vi.waitFor(() =>
      expect(request.mock.calls).toEqual([
        [shellAnswersPath(locale), { signal: expect.any(AbortSignal) }],
      ]),
    );
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));

    await shell.run(ShellCommand.Help);

    expect(shell.log.textContent).toContain(helpStart(locale));
  });

  it('that arrive after clear are not printed', async () => {
    const locale = SITE_LOCALE.pt;
    const answer = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', () => answer.promise);
    const shell = await open(locale);
    await shell.run(ShellCommand.Help);
    await shell.run(ShellCommand.Clear);

    await arrive(answer, locale);

    expect(helpStart(locale)).not.toBe('');
    expect(shell.log.textContent).toContain(shellUi[locale].welcome);
    expect(shell.log.textContent).not.toContain(helpStart(locale));
  });
});
