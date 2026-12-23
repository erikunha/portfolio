import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { setupUser } from '@/tests/support/user';

describe('DesktopTopbar: toggleMotion', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    mounted?.unmount();
    localStorage.clear();
    delete document.body.dataset.motion;
  });

  it('clicking the MOTION button toggles data-motion from on to off', async () => {
    localStorage.setItem(MOTION_STORAGE_KEY, 'on');

    const { SectionNavigationProvider } = await import('@/features/chrome/ui/SectionNavigation');
    const { DesktopTopbar } = await import(
      '@/features/chrome/ui/DesktopTopbar/DesktopTopbar.client'
    );

    mounted = await mountClient(
      createElement(
        SectionNavigationProvider,
        { chrome: siteNavChrome(SITE_LOCALE.en), locale: SITE_LOCALE.en },
        createElement(DesktopTopbar, { brand: null }),
      ),
    );
    const container = mounted.container;

    const btn = within(container).getByRole('button', { name: 'MOTION' });
    expect(btn).not.toBeNull();
    expect(btn?.getAttribute('data-motion')).toBe('on');

    await setupUser().click(btn);

    expect(btn?.getAttribute('data-motion')).toBe('off');
  });

  it('clicking the MOTION button toggles data-motion from off to on', async () => {
    localStorage.setItem(MOTION_STORAGE_KEY, 'off');

    const { SectionNavigationProvider } = await import('@/features/chrome/ui/SectionNavigation');
    const { DesktopTopbar } = await import(
      '@/features/chrome/ui/DesktopTopbar/DesktopTopbar.client'
    );

    mounted = await mountClient(
      createElement(
        SectionNavigationProvider,
        { chrome: siteNavChrome(SITE_LOCALE.en), locale: SITE_LOCALE.en },
        createElement(DesktopTopbar, { brand: null }),
      ),
    );
    const container = mounted.container;

    const btn = within(container).getByRole('button', { name: 'MOTION' });
    expect(btn?.getAttribute('data-motion')).toBe('off');

    await setupUser().click(btn);

    expect(btn?.getAttribute('data-motion')).toBe('on');
  });

  it('calls applyMotion with the new state on toggle', async () => {
    localStorage.setItem(MOTION_STORAGE_KEY, 'on');

    const { SectionNavigationProvider } = await import('@/features/chrome/ui/SectionNavigation');
    const { DesktopTopbar } = await import(
      '@/features/chrome/ui/DesktopTopbar/DesktopTopbar.client'
    );

    mounted = await mountClient(
      createElement(
        SectionNavigationProvider,
        { chrome: siteNavChrome(SITE_LOCALE.en), locale: SITE_LOCALE.en },
        createElement(DesktopTopbar, { brand: null }),
      ),
    );
    const container = mounted.container;

    const btn = within(container).getByRole('button', { name: 'MOTION' });
    await setupUser().click(btn);

    expect(document.body.dataset.motion).toBe('reduce');
    expect(localStorage.getItem(MOTION_STORAGE_KEY)).toBe('off');
  });
});
