import { describe, expect, it } from 'vitest';
import { measured, measuredStates } from './measured';
import { MeasuredStatesSchema } from './measured-states.schema';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

const p95Label = (locale: SiteLocale) =>
  measured[locale].ask.metrics.find((metric) => metric.key === 'p95LatencyMs')?.label;

describe('measured content', () => {
  it('localizes the p95 latency tile label per locale', () => {
    expect(p95Label(SITE_LOCALE.en)).toBe('P95 LATENCY');
    expect(p95Label(SITE_LOCALE.pt)).toBe('LATÊNCIA P95');
  });

  it('keeps the four Lighthouse categories and the desktop then mobile order per locale', () => {
    for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt]) {
      const { metrics, strategies } = measured[locale].psi;
      expect(metrics.map((metric) => metric.key)).toEqual([
        'performance',
        'accessibility',
        'bestPractices',
        'seo',
      ]);
      expect(strategies.map((strategy) => strategy.key)).toEqual(['desktop', 'mobile']);
    }
  });

  it('labels the Portuguese jailbreak tile without an abbreviation', () => {
    const label = (locale: SiteLocale) =>
      measured[locale].ask.metrics.find((metric) => metric.key === 'jailbreakResistance')?.label;
    expect(label(SITE_LOCALE.pt)).toBe('RESISTÊNCIA A JAILBREAK');
    expect(label(SITE_LOCALE.en)).toBe('JAILBREAK RESIST');
  });

  it('tells the reader what to do when the eval is unavailable and avoids jargon', () => {
    expect(measured[SITE_LOCALE.en].ask.unavailable).toBe(
      'Eval results are unavailable right now. Try again later.',
    );
    expect(measured[SITE_LOCALE.pt].ask.unavailable).toBe(
      'Os resultados da avaliação estão indisponíveis agora. Tente de novo mais tarde.',
    );
    for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt]) {
      const { pending, unavailable } = measured[locale].ask;
      expect(`${pending} ${unavailable}`.toLowerCase()).not.toMatch(/aggregate|agregado/);
    }
  });

  it('localizes the mobile side note per locale', () => {
    expect(measured[SITE_LOCALE.en].psi.strategies[1]?.label).toBe('mobile');
    expect(measured[SITE_LOCALE.pt].psi.strategies[1]?.label).toBe('celular');
  });

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'refuses a half-missing note that names no strategy or no time (%s)',
    (locale) => {
      const { perfPartial } = measuredStates[locale];
      const { note } = perfPartial;
      const accepts = (text: string) =>
        MeasuredStatesSchema.safeParse({
          ...measuredStates[locale],
          perfPartial: { ...perfPartial, note: text },
        }).success;

      expect(accepts(note)).toBe(true);
      expect(accepts(note.replace('{strategy}', ''))).toBe(false);
      expect(accepts(note.replace('{time}', ''))).toBe(false);
      expect(
        MeasuredStatesSchema.safeParse({
          ...measuredStates[locale],
          perfPartial: { ...perfPartial, short: perfPartial.short.replace('{strategy}', '') },
        }).success,
      ).toBe(false);
    },
  );
});
