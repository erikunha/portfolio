import { getByRole } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SCROLL_REGION_LABELS } from '@/content/section-labels';
import { SITE_LOCALE } from '@/content/site-locale';
import { About } from './About';

function codeSample(locale: (typeof SITE_LOCALE)[keyof typeof SITE_LOCALE]): Element {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(<About locale={locale} />);
  document.body.append(container);
  try {
    const region = getByRole(container, 'region', {
      name: SCROLL_REGION_LABELS[locale]['sec-readme'],
    });
    const sample = region.querySelector('pre');
    expect(sample, 'the about section renders its code sample').not.toBeNull();
    return sample as Element;
  } finally {
    container.remove();
  }
}

describe('the About code sample language (WCAG 3.1.2)', () => {
  it('marks the English comments as English on the pt-BR page', () => {
    expect(codeSample(SITE_LOCALE.pt).getAttribute('lang')).toBe(SITE_LOCALE.en);
  });

  it('adds no language override on the English page', () => {
    expect(codeSample(SITE_LOCALE.en).hasAttribute('lang')).toBe(false);
  });
});
