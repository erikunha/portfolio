import { getAllByRole, getByRole } from '@testing-library/dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { heroContent } from '@/content/hero';
import { SITE_LOCALE } from '@/content/site-locale';
import { HeroStats } from './HeroStats';

function getDOM() {
  const html = renderToStaticMarkup(
    createElement(HeroStats, {
      stats: heroContent[SITE_LOCALE.en].stats,
      label: heroContent[SITE_LOCALE.en].statsLabel,
    }),
  );
  return document.adoptNode(new DOMParser().parseFromString(html, 'text/html').body);
}

describe('HeroStats', () => {
  it('renders one item per heroContent[SITE_LOCALE.en].stats entry', () => {
    const items = getDOM().querySelectorAll('[data-testid="hero-stats-item"]');
    expect(items).toHaveLength(heroContent[SITE_LOCALE.en].stats.length);
  });

  it('each item renders a value element', () => {
    const values = getAllByRole(getDOM(), 'definition');
    expect(values).toHaveLength(heroContent[SITE_LOCALE.en].stats.length);
  });

  it('each item renders a label element', () => {
    const labels = getAllByRole(getDOM(), 'term');
    expect(labels).toHaveLength(heroContent[SITE_LOCALE.en].stats.length);
  });

  it('first stat value matches heroContent[SITE_LOCALE.en].stats[0].value', () => {
    const first = getAllByRole(getDOM(), 'definition')[0];
    expect(first).not.toBeNull();
    const expectedValue = heroContent[SITE_LOCALE.en].stats[0]?.value;
    expect(expectedValue).toBeDefined();
    expect(first?.textContent).toBe(expectedValue);
  });

  it('uses the caller label for an alternate stats set', () => {
    const html = renderToStaticMarkup(
      createElement(HeroStats, {
        stats: [{ value: '99%', label: 'availability' }],
        label: 'Service reliability',
      }),
    );
    const dom = document.adoptNode(new DOMParser().parseFromString(html, 'text/html').body);
    const container = getByRole(dom, 'region', { name: 'Service reliability' });
    expect(container?.getAttribute('aria-label')).toBe('Service reliability');
    expect(getByRole(container, 'term')?.textContent).toBe('availability');
    expect(getByRole(container, 'definition')?.textContent).toBe('99%');
  });

  it('container carries aria-label for AT context', () => {
    const container = getByRole(getDOM(), 'region', {
      name: heroContent[SITE_LOCALE.en].statsLabel,
    });
    expect(container.getAttribute('data-testid')).toBe('hero-stats');
    expect(container.getAttribute('aria-label')).toBe(heroContent[SITE_LOCALE.en].statsLabel);
  });
});
