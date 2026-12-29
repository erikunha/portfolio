'use client';

import './globals.css';
import type { RouteErrorProps } from '@/features/errors/ui/ErrorPages/ErrorPages.client';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';
import { useRetryFailedPage } from '@/lib/errors/retry-failed-page';

export default function GlobalError({ error, retry }: RouteErrorProps) {
  return <GlobalErrorPage error={error} retry={useRetryFailedPage(error, retry)} />;
}
