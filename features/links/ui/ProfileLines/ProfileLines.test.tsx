import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { ProfileLines } from './ProfileLines';

describe('ProfileLines', () => {
  it('is a labelled section with its own heading', () => {
    render(<ProfileLines locale={SITE_LOCALE.pt} />);
    const section = screen.getByRole('region', { name: 'perfis' });
    expect(section).toHaveAttribute('data-col', 'profiles');
    const heading = within(section).getByRole('heading', { level: 2, name: 'perfis' });
    expect(heading?.textContent).toBe('perfis');
    expect(section?.getAttribute('aria-labelledby')).toBe(heading?.id);
  });

  it('names the section in the page language', () => {
    render(<ProfileLines locale={SITE_LOCALE.en} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('profiles');
  });

  it('tags every outbound row with the bio campaign so clicks are attributable', () => {
    render(<ProfileLines locale={SITE_LOCALE.pt} />);
    const portfolio = screen.getByRole('link', { name: /portfólio/i });
    expect(portfolio).toBeDefined();

    const href = new URL(portfolio?.getAttribute('href') ?? '');
    expect(href.searchParams.get('utm_source')).toBe('bio');
    expect(href.searchParams.get('utm_content')).toBe('portfolio');
  });

  it('omits a profile that has no confirmed destination rather than linking nowhere', () => {
    render(<ProfileLines locale={SITE_LOCALE.pt} />);
    expect(screen.queryByRole('link', { name: /instagram/i })).toBeNull();
  });

  it('renders a profile as soon as its destination is confirmed', () => {
    render(<ProfileLines locale={SITE_LOCALE.pt} />);
    const tiktok = screen.getByRole('link', { name: /tiktok/i });
    expect(tiktok?.getAttribute('href')).toContain('tiktok.com/@eriknagringaa');
    expect(new URL(tiktok?.getAttribute('href') ?? '').searchParams.get('utm_content')).toBe(
      'tiktok',
    );
  });

  it('keeps the e-mail out of the profiles: it belongs to the contact section', () => {
    const { container } = render(<ProfileLines locale={SITE_LOCALE.pt} />);
    expect(screen.queryByRole('link', { name: /e-mail/i })).toBeNull();
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it('shows the host of each destination at the right edge of its row, without the tracking query', () => {
    render(<ProfileLines locale={SITE_LOCALE.pt} />);
    const github = screen.getByRole('link', { name: /github/i });
    expect(github?.querySelector('.links-line-host')?.textContent).toBe('github.com/erikunha');
  });

  it('opens rows in a new tab without leaking the opener', () => {
    render(<ProfileLines locale={SITE_LOCALE.pt} />);
    const github = screen.getByRole('link', { name: /github/i });
    expect(github?.getAttribute('target')).toBe('_blank');
    expect(github?.getAttribute('rel')).toContain('noopener');
  });

  it('hides the glyph and the arrow from screen readers so a row reads as label, host and hint', () => {
    render(<ProfileLines locale={SITE_LOCALE.en} />);
    const github = screen.getByRole('link', { name: /github/i });
    expect(github?.querySelector('.links-line-glyph')?.getAttribute('aria-hidden')).toBe('true');
    expect(github?.querySelector('.links-line-arrow')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders the English labels on the English route', () => {
    render(<ProfileLines locale={SITE_LOCALE.en} />);
    expect(screen.getAllByRole('link')[0]).toHaveAccessibleName(/^Portfolio/);
  });

  it('announces that every row opens a new tab, in the page language', () => {
    const en = render(<ProfileLines locale={SITE_LOCALE.en} />);
    expect(en.getByRole('link', { name: /github/i })).toHaveAccessibleName(/opens in a new tab/i);
    en.unmount();
    const pt = render(<ProfileLines locale={SITE_LOCALE.pt} />);
    expect(pt.getByRole('link', { name: /github/i })).toHaveAccessibleName(
      /abre em uma nova guia/i,
    );
  });
});
