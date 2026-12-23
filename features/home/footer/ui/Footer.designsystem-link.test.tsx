import { within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { Footer } from './Footer';

describe('Footer destinations', () => {
  it('keeps design-system links internal and uses the canonical www self-link', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(<Footer locale={SITE_LOCALE.en} />);
    const allLinks = within(host).getAllByRole('link', { hidden: true });
    const links = allLinks.filter((link) => link.getAttribute('href') === '/design-system');
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link.getAttribute('target')).not.toBe('_blank');
    expect(
      allLinks.find((link) => link.getAttribute('href') === 'https://erikunha.dev'),
    ).toBeUndefined();
    expect(
      allLinks.find((link) => link.getAttribute('href') === 'https://www.erikunha.dev'),
    ).toBeDefined();
  });

  it('marks only external netstat endpoints with the opens-externally glyph', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(<Footer locale={SITE_LOCALE.en} />);
    const links = within(within(host).getByRole('table')).getAllByRole('link');
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const external = link.getAttribute('target') === '_blank';
      expect(
        link.querySelector('.footer-link-glyph') !== null,
        `glyph must match external flag for ${link.getAttribute('href')}`,
      ).toBe(external);
    }
  });
});
