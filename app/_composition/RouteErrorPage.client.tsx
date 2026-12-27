'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { SiteShell } from '@/app/_composition/SiteShell';
import { serverErrorContent } from '@/content/server-error-detail';
import { localeOfPath } from '@/content/site-locale';
import {
  type RouteErrorProps,
  ServerErrorMain,
  useErrorReport,
} from '@/features/errors/ui/ErrorPages/ErrorPages.client';
import { readText } from '@/lib/errors/read-thrown';

function useLeaveOnAddressChange() {
  useEffect(() => {
    const failedAddress = window.location.href;
    const leave = () => {
      const { hash, href: target } = window.location;
      if (target === failedAddress || document.getElementById(hash.slice(1))) return;
      window.history.replaceState(null, '', '?');
      window.location.replace(target);
    };
    window.addEventListener('popstate', leave);
    return () => window.removeEventListener('popstate', leave);
  }, []);
}

export function RouteErrorPage({ error, retry }: RouteErrorProps) {
  const locale = localeOfPath(usePathname());
  useErrorReport('[RouteError]', error);
  useLeaveOnAddressChange();

  return (
    <SiteShell locale={locale}>
      <ServerErrorMain
        retry={retry}
        content={serverErrorContent[locale]}
        digest={readText(error, 'digest')}
      />
    </SiteShell>
  );
}
