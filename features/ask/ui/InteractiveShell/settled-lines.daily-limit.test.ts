import { describe, expect, it } from 'vitest';
import { askErrors } from '@/content/ask-errors';
import { shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { failureForResponse } from './settled-lines';

const HOUR_S = 3_600;
const MOST_OF_A_DAY_S = 79_200;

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
    it('shows the sentence from the server, not a countdown, for the daily limit', () => {
      const failure = refused(locale, MOST_OF_A_DAY_S);

      expect(failure.message).toBe(
        `${askErrors[locale].rateLimited}. ${shellUi[locale].localAvailable}`,
      );
      expect(failure.detail.retryAfter).toBeUndefined();
    });

    it('still counts down a wait that fits in the hourly window', () => {
      expect(refused(locale, HOUR_S).detail.retryAfter).toBe(HOUR_S);
      expect(refused(locale, HOUR_S + 1).detail.retryAfter).toBeUndefined();
    });
  },
);
