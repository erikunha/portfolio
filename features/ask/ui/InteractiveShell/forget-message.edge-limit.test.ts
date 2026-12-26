import { afterEach, describe, expect, it, vi } from 'vitest';
import { fillShellState, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { forgetRequest } from '@/features/ask/ui/forget-request.client';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { describeForget } from './forget-message';

const cases = Object.values(SITE_LOCALE).flatMap(
  (locale) =>
    [
      { locale, retry: 'without', headers: {}, unit: 'minutesUnit', left: 1 },
      { locale, retry: 'with', headers: { 'Retry-After': '30' }, unit: 'secondsUnit', left: 30 },
    ] as const,
);

describe('forget limited before the route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(cases)(
    'reads as a rate limit ($locale, $retry Retry-After)',
    async ({ locale, headers, unit, left }) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response('Too Many Requests', { status: HTTP_STATUS.tooManyRequests, headers }),
        ),
      );
      const states = shellStates[locale];
      const ui = shellUi[locale];

      const result = await forgetRequest('7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa');

      expect(describeForget(result, ui, states)).toBe(
        fillShellState(ui.forgetRateLimited, { left: `${left} ${states[unit]}` }),
      );
    },
  );
});
