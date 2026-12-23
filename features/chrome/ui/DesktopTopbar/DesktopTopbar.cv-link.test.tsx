import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { SectionNavigationProvider } from '@/features/chrome/ui/SectionNavigation';

describe('DesktopTopbar CV link', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
  });

  it('opens the text CV reading view, not the static PDF download', async () => {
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
    const links = within(mounted.container).getAllByRole('link');
    const cv = within(mounted.container).getByRole('link', { name: 'VIEW_CV' });

    expect(cv?.getAttribute('href')).toBe('/cv');
    expect(cv?.hasAttribute('download')).toBe(false);
    expect(links.some((link) => link.getAttribute('href')?.endsWith('.pdf'))).toBe(false);
  });
});
