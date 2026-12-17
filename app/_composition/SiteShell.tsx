import type { ReactNode } from 'react';
import { BrandLink } from '@/components/BrandLink';
import { CRTOverlay } from '@/components/responsive/CRTOverlay';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import type { SiteLocale } from '@/content/site-locale';
import { AppShell } from '@/features/chrome/ui/AppShell';

export function SiteShell({
  locale,
  route,
  drawerExtra,
  skipLinks,
  children,
}: {
  locale: SiteLocale;
  route?: string | undefined;
  drawerExtra?: ReactNode;
  skipLinks?: ReactNode;
  children: ReactNode;
}) {
  return (
    <AppShell
      brand={<BrandLink locale={locale} />}
      chrome={siteNavChrome(locale)}
      drawerExtra={drawerExtra}
      locale={locale}
      overlay={<CRTOverlay />}
      route={route}
      skipLabel={NAVIGATION[locale].copy.skipLabel}
      skipLinks={skipLinks}
    >
      {children}
    </AppShell>
  );
}
