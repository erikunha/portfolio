import { describe, expect, it } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { fillShellState, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { failureForResponse } from './settled-lines';

const HOUR_S = 3_600;
const MOST_OF_A_DAY_S = 22 * HOUR_S;

function refused(locale: 'en' | 'pt', retryAfter: number) {
  return failureForResponse({
    status: HTTP_STATUS.tooManyRequests,
    errorDetail: askErrors[locale].rateLimited,
    retryAfterHeader: String(retryAfter),
    states: shellStates[locale],
    ui: shellUi[locale],
  });
}

describe.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
  'a refusal by the question limit in %s',
  (locale) => {
    const states = shellStates[locale];

    it('counts down a wait of most of a day in hours', () => {
      const failure = refused(locale, MOST_OF_A_DAY_S);

      expect(failure.message).toBe(
        `${fillShellState(states.slowDown, { left: '22 h' })}. ${states.localCommands}`,
      );
      expect(failure.detail).toEqual({ retryAfter: MOST_OF_A_DAY_S });
    });

    it('words a wait of a whole hour as one hour', () => {
      const failure = refused(locale, HOUR_S);

      expect(failure.message).toBe(
        `${fillShellState(states.slowDown, { left: '1 h' })}. ${states.localCommands}`,
      );
      expect(failure.detail).toEqual({ retryAfter: HOUR_S });
    });
  },
);
