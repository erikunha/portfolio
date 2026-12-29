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
import { FAILED_ADDRESS_MARK } from '@/lib/errors/failed-address';
import { readText } from '@/lib/errors/read-thrown';
import { useRetryFailedPage } from '@/lib/errors/retry-failed-page';

function unmarkAddress() {
  const { pathname, search, hash } = window.location;
  if (search === FAILED_ADDRESS_MARK) {
    window.history.replaceState(null, '', `${pathname}${hash}`);
  }
}

function useMarkedFailedAddress() {
  useEffect(() => {
    const failedPath = window.location.pathname;
    const mark = () => {
      const { pathname, search, hash } = window.location;
      if (pathname !== failedPath) window.location.reload();
      else if (!search) window.history.replaceState(null, '', `${FAILED_ADDRESS_MARK}${hash}`);
    };
    mark();
    window.addEventListener('popstate', mark);
    return () => {
      window.removeEventListener('popstate', mark);
      unmarkAddress();
      window.addEventListener('popstate', unmarkAddress);
    };
  }, []);
}

export function RouteErrorPage({ error, retry }: RouteErrorProps) {
  const locale = localeOfPath(usePathname());
  useErrorReport('[RouteError]', error);
  useMarkedFailedAddress();
  const retryPage = useRetryFailedPage(error, retry);

  return (
    <SiteShell locale={locale}>
      <ServerErrorMain
        retry={retryPage}
        content={serverErrorContent[locale]}
        digest={readText(error, 'digest')}
      />
    </SiteShell>
  );
}
