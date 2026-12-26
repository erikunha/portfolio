import { within } from '@testing-library/react';
import { afterEach, describe, expect, vi } from 'vitest';
import { submitQuestion } from '@/__tests__/helpers/InteractiveShell.setup';
import type { MountedClient } from '@/__tests__/helpers/render';
import { it, settleTestBodies } from '@/__tests__/helpers/settled-it';
import { renderShell } from '@/__tests__/helpers/shell';
import { fillShellState, shellStates } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { HTTP_STATUS } from '@/lib/http/http-status';

const cases = Object.values(SITE_LOCALE).flatMap(
  (locale) =>
    [
      { locale, retry: 'without', headers: {}, seconds: 60, unit: 'minutesUnit', left: 1 },
      {
        locale,
        retry: 'with',
        headers: { 'Retry-After': '30' },
        seconds: 30,
        unit: 'secondsUnit',
        left: 30,
      },
    ] as const,
);

describe.each(cases)(
  'InteractiveShell limited before the route ($locale, $retry Retry-After)',
  ({ locale, headers, unit, left }) => {
    let mounted: MountedClient;

    afterEach(async () => {
      await settleTestBodies();
      mounted?.unmount();
      vi.unstubAllGlobals();
    });

    it('reads as a rate limit and asks once', async () => {
      const send = vi.fn(
        async () =>
          new Response('Too Many Requests', { status: HTTP_STATUS.tooManyRequests, headers }),
      );
      vi.stubGlobal('fetch', send);
      mounted = await renderShell(locale);
      await submitQuestion(mounted.container, 'qual a stack dele?');

      const states = shellStates[locale];
      const log = within(mounted.container).getByRole('log');
      expect(log.textContent).toContain(
        fillShellState(states.slowDown, { left: `${left} ${states[unit]}` }),
      );
      expect(log.textContent).toContain(states.localCommands);
      expect(send).toHaveBeenCalledTimes(1);
    });
  },
);
