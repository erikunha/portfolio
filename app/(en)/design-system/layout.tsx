import '@/app/css/links.css';
import '@/app/css/design-system.css';
import type { ReactNode } from 'react';
import { SiteShell } from '@/app/_composition/SiteShell';
import { PageMain } from '@/components/PageMain';
import { SITE_LOCALE } from '@/content/site-locale';
import { DS_NAV, DS_NAV_ID, DS_ROOT_PATH, DS_SKIP_NAV_LABEL } from './_components/ds-nav';
import { DsDrawerNav, DsNavNoScript, PagerNav, Sidebar } from './_components/Sidebar.client';

export const ensureStatic = 'navigation';

export default function DesignSystemLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell
      locale={SITE_LOCALE.en}
      route={DS_ROOT_PATH}
      drawerExtra={<DsDrawerNav nav={DS_NAV} />}
      skipLinks={
        <a href={`#${DS_NAV_ID}`} className="skip-to-content ds-skip-nav">
          {DS_SKIP_NAV_LABEL}
        </a>
      }
    >
      <div className="page-container page-main ds-layout">
        <Sidebar nav={DS_NAV} />
        <PageMain className="ds-main ds-prose">
          {children}
          <PagerNav pager={DS_NAV.pager} />
        </PageMain>
        <DsNavNoScript nav={DS_NAV} />
      </div>
    </SiteShell>
  );
}
