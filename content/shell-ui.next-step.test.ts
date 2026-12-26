import { describe, expect, it } from 'vitest';
import { askErrors } from './ask-errors';
import { shellStates, shellUi } from './shell-ui';
import { SITE_LOCALE } from './site-locale';

const WORDS = {
  [SITE_LOCALE.en]: { retry: 'Try again', incomplete: 'The answer is incomplete.' },
  [SITE_LOCALE.pt]: { retry: 'Tente de novo', incomplete: 'A resposta está incompleta.' },
};

describe.each(Object.values(SITE_LOCALE))('shell sentences after no full answer (%s)', (locale) => {
  const { retry, incomplete } = WORDS[locale];

  it('names a used up limit in the words of the server sentence', () => {
    const [limitReached = ''] = askErrors[locale].rateLimited.split(':');

    expect(shellStates[locale].slowDown).toContain(limitReached);
  });

  it('says on a timeout that the answer is incomplete', () => {
    expect(shellStates[locale].timeoutBody).toContain(incomplete);
  });

  it('gives a next step when the answer did not come', () => {
    expect(shellUi[locale].bodyUnavailable).toContain(retry);
    expect(shellUi[locale].empty).toContain(retry);
  });
});
