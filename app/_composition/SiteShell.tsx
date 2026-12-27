import type { ReactNode } from 'react';
import { BrandLink } from '@/components/BrandLink';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import type { SiteLocale } from '@/content/site-locale';
import { AppShell } from '@/features/chrome/ui/AppShell';
import { SectionMenuBody, SectionMenuFoot } from '@/features/chrome/ui/SectionMenu/SectionMenuBody';
import { CRTOverlay } from '@/features/motion/ui/CRTOverlay';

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
      menu={
        <>
          <SectionMenuBody locale={locale} />
          <SectionMenuFoot locale={locale} />
        </>
      }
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
