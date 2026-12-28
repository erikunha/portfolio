'use client';

import '@/lib/errors/error-bridge.client';
import type { ReactNode } from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { MAIN_CONTENT_ID } from '@/components/PageMain';
import type { SiteNavChrome } from '@/content/navigation';
import type { SiteLocale } from '@/content/site-locale';
import { DesktopTopbar } from '@/features/chrome/ui/DesktopTopbar';
import { Dock } from '@/features/chrome/ui/Dock';
import { MobileTitleBar } from '@/features/chrome/ui/MobileTitleBar';
import { OfflineNotice } from '@/features/chrome/ui/OfflineNotice';
import { PositionMeter } from '@/features/chrome/ui/PositionMeter';
import {
  SectionNavigation,
  SectionNavigationProvider,
} from '@/features/chrome/ui/SectionNavigation';
import { StatusBar } from '@/features/chrome/ui/StatusBar';
import { ToTopButton } from '@/features/chrome/ui/ToTopButton';

export function AppShell({
  brand,
  children,
  drawerExtra,
  chrome,
  locale,
  overlay,
  route,
  skipLabel,
  skipLinks,
}: {
  brand: ReactNode;
  children: ReactNode;
  drawerExtra?: ReactNode;
  chrome: SiteNavChrome;
  locale: SiteLocale;
  overlay?: ReactNode;
  route?: string | undefined;
  skipLabel: string;
  skipLinks?: ReactNode;
}) {
  return (
    <>
      <a href={`#${MAIN_CONTENT_ID}`} className="skip-to-content">
        {skipLabel}
      </a>
      {skipLinks}
      <SectionNavigationProvider chrome={chrome} locale={locale} route={route ?? null}>
        <SectionNavigation extra={drawerExtra} />
        <ErrorBoundary fallback={null}>{overlay}</ErrorBoundary>
        <div className="desktop-only">
          <DesktopTopbar brand={brand} />
        </div>
        <div className="mobile-only">
          <StatusBar />
        </div>
        <div className="offline-slot">
          <OfflineNotice copy={chrome.offline} />
        </div>
        <div className="mobile-only">
          <MobileTitleBar brand={brand} />
        </div>
        <div className="app-content">{children}</div>
        <Dock />
        <PositionMeter />
        <ToTopButton />
      </SectionNavigationProvider>
    </>
  );
}
