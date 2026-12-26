import { getAllByRole } from '@testing-library/dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { heroContent } from '@/content/hero';
import { SITE_LOCALE } from '@/content/site-locale';
import { HeroStats } from './HeroStats';

const NO_BREAK_SPACE = ' ';

function labels(locale: (typeof SITE_LOCALE)[keyof typeof SITE_LOCALE]): string[] {
  const html = renderToStaticMarkup(
    createElement(HeroStats, {
      stats: heroContent[locale].stats,
      label: heroContent[locale].statsLabel,
    }),
  );
  const dom = document.adoptNode(new DOMParser().parseFromString(html, 'text/html').body);
  return [...getAllByRole(dom, 'term')].map((node) => node.textContent ?? '');
}

describe('HeroStats label tails', () => {
  it('keeps the closing number and unit with the words before it in pt-BR', () => {
    const [lcp, , , judge] = labels(SITE_LOCALE.pt);
    expect(lcp).toContain(`para${NO_BREAK_SPACE}1,3${NO_BREAK_SPACE}s`);
    expect(judge).toContain(`41${NO_BREAK_SPACE}casos`);
  });

  it('keeps the closing number and unit with the words before it in English', () => {
    const [lcp, conversion, , judge] = labels(SITE_LOCALE.en);
    expect(lcp).toContain(`to${NO_BREAK_SPACE}1.3${NO_BREAK_SPACE}s`);
    expect(conversion).toContain(`A/B${NO_BREAK_SPACE}tests`);
    expect(judge).toContain(`41${NO_BREAK_SPACE}cases`);
  });
});
