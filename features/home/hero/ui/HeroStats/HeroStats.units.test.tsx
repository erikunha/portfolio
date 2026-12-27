import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { heroContent } from '@/content/hero';
import { SITE_LOCALE } from '@/content/site-locale';
import { HeroStats } from './HeroStats';

const NUMBER_THEN_UNIT = /\d (?:ms|s)(?!\p{L})/u;

describe('HeroStats numbers and units', () => {
  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'keeps every number on the same line as its unit in %s',
    (locale) => {
      const { stats, statsLabel } = heroContent[locale];
      expect(stats.some(({ label }) => NUMBER_THEN_UNIT.test(label))).toBe(true);

      render(<HeroStats stats={stats} label={statsLabel} />);

      const shown = screen.getAllByRole('term').map((term) => term.textContent ?? '');
      expect(shown.filter((label) => NUMBER_THEN_UNIT.test(label))).toEqual([]);
    },
  );
});
