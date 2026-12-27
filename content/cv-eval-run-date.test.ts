import { describe, expect, it } from 'vitest';
import { LATEST_CI_EVAL_RUN } from './ask-eval-runs';
import { cvCopy } from './cv-copy';
import { SITE_LOCALE } from './site-locale';

const NAMED_BY_DATE = {
  [SITE_LOCALE.en]: `a CI run on ${LATEST_CI_EVAL_RUN.date} scored`,
  [SITE_LOCALE.pt]: `uma rodada de CI em ${LATEST_CI_EVAL_RUN.date} teve`,
};
const CLAIMS_RECENCY = /\b(latest|newest|most recent|last)\b|mais recente|última|último/i;

describe.each([SITE_LOCALE.en, SITE_LOCALE.pt])('the eval run on the CV (%s)', (locale) => {
  it('is named by its date', () => {
    expect(cvCopy[locale].summary).toContain(NAMED_BY_DATE[locale]);
  });

  it('is not called the latest, because the home shows newer runs as CI publishes them', () => {
    expect(cvCopy[locale].summary).not.toMatch(CLAIMS_RECENCY);
  });
});
