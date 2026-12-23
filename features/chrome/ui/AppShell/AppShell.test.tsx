import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { AppShell } from './AppShell.client';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('@/features/chrome/ui/SectionNavigation', () => ({
  SectionNavigationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SectionNavigation: () => null,
}));
vi.mock('@/features/chrome/ui/DesktopTopbar', () => ({ DesktopTopbar: () => null }));
vi.mock('@/features/chrome/ui/Dock', () => ({ Dock: () => null }));
vi.mock('@/features/chrome/ui/MobileTitleBar', () => ({ MobileTitleBar: () => null }));
vi.mock('@/features/chrome/ui/PositionMeter', () => ({ PositionMeter: () => null }));
vi.mock('@/features/chrome/ui/StatusBar', () => ({ StatusBar: () => null }));
vi.mock('@/features/chrome/ui/OfflineNotice', () => ({ OfflineNotice: () => null }));
vi.mock('@/features/chrome/ui/ToTopButton', () => ({ ToTopButton: () => null }));

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 204 })),
  );
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function ThrowingOverlay(): never {
  throw new Error('decorative crash');
}

describe('AppShell when the decorative overlay slot throws', () => {
  it('renders nothing for it and keeps the page content', () => {
    render(
      <AppShell
        brand={null}
        chrome={siteNavChrome(SITE_LOCALE.en)}
        locale={SITE_LOCALE.en}
        overlay={<ThrowingOverlay />}
        skipLabel="skip"
      >
        <p>page body</p>
      </AppShell>,
    );
    expect(screen.getByText('page body')).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
