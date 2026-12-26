'use client';

import { usePathname } from 'next/navigation';
import { SiteShell } from '@/app/_composition/SiteShell';
import { serverErrorContent } from '@/content/server-error-detail';
import { localeOfPath } from '@/content/site-locale';
import {
  type RouteErrorProps,
  ServerErrorMain,
  useErrorReport,
} from '@/features/errors/ui/ErrorPages/ErrorPages.client';
import { readText } from '@/lib/errors/read-thrown';

export function RouteErrorPage({ error, retry }: RouteErrorProps) {
  const locale = localeOfPath(usePathname());
  const stamps = useErrorReport('[RouteError]', error);

  return (
    <SiteShell locale={locale}>
      <ServerErrorMain
        retry={retry}
        content={serverErrorContent[locale]}
        stamps={stamps}
        digest={readText(error, 'digest')}
      />
    </SiteShell>
  );
}
