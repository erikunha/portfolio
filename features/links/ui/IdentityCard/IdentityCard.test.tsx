import { render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { linksContent } from '@/content/links';
import { profile, profileStack } from '@/content/profile';
import { SITE_LOCALE } from '@/content/site-locale';
import { IdentityCard } from './IdentityCard';

describe('IdentityCard', () => {
  it('shows a photograph rather than typeset initials', () => {
    const { container } = render(<IdentityCard locale={SITE_LOCALE.pt} />);
    const img = screen.getByRole('presentation');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toContain('avatar');
    expect(
      container.textContent,
      'the initials were a stand-in for the photo; leaving both renders the monogram on top of the face',
    ).not.toMatch(/\bEC\b/);
  });

  it('keeps the photo out of the accessibility tree, because the name sits beside it', () => {
    render(<IdentityCard locale={SITE_LOCALE.pt} />);
    expect(screen.getByRole('presentation')?.getAttribute('alt')).toBe('');
  });

  it('renders the name and the two identity rows, host and stack', () => {
    render(<IdentityCard locale={SITE_LOCALE.pt} />);
    expect(screen.getByText(linksContent.profile.name)).toBeVisible();
    expect([...screen.getAllByRole('term')].map((dt) => dt.textContent)).toEqual(['host', 'stack']);
    expect(screen.getAllByRole('definition')).toHaveLength(2);
  });

  it('lists the full profile stack, every item, in profile order', () => {
    render(<IdentityCard locale={SITE_LOCALE.en} />);
    const stack = screen.getAllByRole('definition')[1]?.textContent;
    expect(stack).toBe(profileStack.all.join(' · '));
  });

  it('drops the launch status now that the channel has uploads', () => {
    for (const locale of [SITE_LOCALE.pt, SITE_LOCALE.en]) {
      const { container } = render(<IdentityCard locale={locale} />);
      expect(container.textContent).not.toMatch(/chegando|landing soon/);
      expect(container.querySelector('.badge-dot')).toBeNull();
    }
  });

  it('links the current employer in the host row for both locales', () => {
    for (const locale of [SITE_LOCALE.pt, SITE_LOCALE.en]) {
      const { container } = render(<IdentityCard locale={locale} />);
      const links = within(container).getAllByRole('link');
      expect(links).toHaveLength(1);
      expect(links[0]?.getAttribute('href')).toBe(profile.currentEmployer.url);
      expect(links[0]?.getAttribute('target')).toBe('_blank');
      expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(links[0]?.textContent).toContain(profile.currentEmployer.name);
    }
  });

  it('localises the rows that carry both languages', () => {
    const pt = render(<IdentityCard locale={SITE_LOCALE.pt} />).container.textContent;
    const en = render(<IdentityCard locale={SITE_LOCALE.en} />).container.textContent;
    expect(pt).toContain('remoto');
    expect(en).toContain('remote');
    expect(pt).not.toBe(en);
  });

  it('puts the full first tagline in the server HTML, so typing is only an enhancement', () => {
    const html = renderToString(<IdentityCard locale={SITE_LOCALE.en} />);
    expect(html).toContain(linksContent.profile.taglines[SITE_LOCALE.en][0]);
    const pt = renderToString(<IdentityCard locale={SITE_LOCALE.pt} />);
    expect(pt).toContain(linksContent.profile.taglines[SITE_LOCALE.pt][0]);
  });

  it('shows the first tagline at once when the MOTION switch is off', () => {
    vi.useFakeTimers();
    localStorage.setItem('erik.motion', 'off');
    const { container } = render(<IdentityCard locale={SITE_LOCALE.en} />);
    vi.advanceTimersByTime(5_000);
    const typed = container.querySelector('.tagline-live [aria-hidden="true"]:not(.boot-cursor)');
    expect(typed?.textContent).toBe(linksContent.profile.taglines[SITE_LOCALE.en][0]);
    vi.useRealTimers();
    localStorage.removeItem('erik.motion');
  });
  it('reserves the tallest tagline with hidden sizers so cycling never shifts layout', async () => {
    const { profile } = (await import('@/content/links')).linksContent;
    const { container } = render(<IdentityCard locale={SITE_LOCALE.pt} />);
    const sizers = [...container.querySelectorAll('.tagline-sizer')];
    expect(sizers.map((el) => el.textContent)).toEqual([...profile.taglines[SITE_LOCALE.pt]]);
    for (const el of sizers) expect(el.getAttribute('aria-hidden')).toBe('true');
  });
});
