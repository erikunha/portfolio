import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { SectionNavigationProvider } from '@/features/chrome/ui/SectionNavigation';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installMatchMedia } from '@/tests/support/match-media';
import { Dock } from './Dock.client';

describe('Dock columns', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('declares one column per control, so a half-parsed dock does not stretch its first items', () => {
    installIntersectionObserver();
    installMatchMedia(false);
    const chrome = siteNavChrome(SITE_LOCALE.en);
    render(
      <SectionNavigationProvider chrome={chrome} locale={SITE_LOCALE.en}>
        <Dock />
      </SectionNavigationProvider>,
    );
    const nav = screen.getByRole('navigation', { name: 'primary' });
    expect(nav?.style.getPropertyValue('--dock-columns')).toBe(
      String(chrome.navigation.dock.length),
    );
  });
});
