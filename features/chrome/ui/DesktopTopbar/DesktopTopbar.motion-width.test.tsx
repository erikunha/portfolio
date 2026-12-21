import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { SectionNavigationProvider } from '@/features/chrome/ui/SectionNavigation';
import { longestCopy } from '@/lib/format/longest-copy';
import { setupUser } from '@/tests/support/user';

vi.mock('next/navigation', () => ({ usePathname: () => null }));

const TOGGLE = '.topbar-action-toggle';
const STATE_SLOT = '.topbar-motion-state';

async function renderTopbar(): Promise<MountedClient> {
  const { DesktopTopbar } = await import('@/features/chrome/ui/DesktopTopbar/DesktopTopbar.client');
  return mountClient(
    createElement(
      SectionNavigationProvider,
      { chrome: siteNavChrome(SITE_LOCALE.en), locale: SITE_LOCALE.en },
      createElement(DesktopTopbar, { brand: createElement('a', { href: '/' }, 'brand') }),
    ),
  );
}

describe('DesktopTopbar: MOTION toggle keeps one width in both states', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    localStorage.clear();
    delete document.body.dataset.motion;
  });

  it('reserves the longer state word so VIEW_CV and HIRE do not shift', async () => {
    const { motionOn, motionOff } = NAVIGATION[SITE_LOCALE.en].copy;
    const reserved = longestCopy([motionOn, motionOff]);
    mounted = await renderTopbar();
    const slot = mounted.container.querySelector(`${TOGGLE} ${STATE_SLOT}`);
    expect(slot, 'the state word sits in a slot that owns the reserved width').not.toBeNull();
    expect(slot?.getAttribute('data-reserve')).toBe(reserved);
    const stateBefore = slot?.textContent;

    await setupUser().click(within(mounted.container).getByRole('button', { name: 'MOTION' }));
    const after = mounted.container.querySelector(`${TOGGLE} ${STATE_SLOT}`);
    expect(after?.getAttribute('data-reserve')).toBe(reserved);
    expect(after?.textContent, 'the toggle changed the visible state word').not.toBe(stateBefore);
  });
});
