import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { MOTION_STATE_SEPARATOR } from '@/content/motion-toggle';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { setupUser } from '@/tests/support/user';

const { copy } = NAVIGATION[SITE_LOCALE.en];

describe('DesktopTopbar MOTION toggle shows its state', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    mounted?.unmount();
    localStorage.clear();
    delete document.body.dataset.motion;
  });

  async function mountTopbar(initial: boolean) {
    localStorage.setItem(MOTION_STORAGE_KEY, initial ? 'on' : 'off');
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
    return within(mounted.container).getByRole('button', { name: 'MOTION' });
  }

  it('prints ON next to the label while motion runs and OFF after the click', async () => {
    const button = await mountTopbar(true);
    expect(button.textContent, 'the visible state label is missing').toContain(
      `${MOTION_STATE_SEPARATOR}${copy.motionOn}`,
    );
    await setupUser().click(button);
    expect(button.textContent).toContain(`${MOTION_STATE_SEPARATOR}${copy.motionOff}`);
    expect(button.textContent).not.toContain(`${MOTION_STATE_SEPARATOR}${copy.motionOn}`);
  });

  it('keeps aria-pressed as the programmatic state and the accessible name on the label only', async () => {
    const button = await mountTopbar(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    const hidden = [...button.querySelectorAll('[aria-hidden="true"]')].find((node) =>
      node.textContent?.includes(copy.motionOff),
    );
    expect(hidden, 'the state text must be hidden from the accessible name').toBeDefined();
  });
});
