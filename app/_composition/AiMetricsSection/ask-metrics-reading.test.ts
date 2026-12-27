import { describe, expect, it } from 'vitest';
import { measuredLine, SECTION_MENU_LINES } from '@/content/section-menu';
import { SITE_LOCALES } from '@/content/site-locale';
import { measuredRates } from './ask-metrics-reading';

const reading = (evalPassRate: number, jailbreakResistance: number) => ({
  evalPassRate,
  jailbreakResistance,
  p95LatencyMs: 1,
  costPerAnswer: 1,
  lastRun: '2026-01-01T00:00:00.000Z',
});

describe('the measured rates of the section menu', () => {
  it('rounds the reading the way the Measured tiles do', () => {
    expect(measuredRates('en', reading(0.834, 0.496))).toEqual({
      passRate: '83%',
      refusalRate: '50%',
    });
  });

  it('has no rates without evaluation data', () => {
    expect(measuredRates('en', null)).toBeNull();
  });

  it.each(SITE_LOCALES)('keeps the longest %s sentence within the other sentences', (locale) => {
    const longest = measuredLine(locale, { passRate: '100%', refusalRate: '100%' });
    const others = Object.values(SECTION_MENU_LINES).map((line) => line[locale].length);
    expect(longest.length).toBeLessThanOrEqual(Math.max(...others));
  });
});
