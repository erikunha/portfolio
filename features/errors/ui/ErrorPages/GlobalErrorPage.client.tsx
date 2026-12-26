'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { PageMain } from '@/components/PageMain';
import { type ServerErrorCore, serverErrorCore } from '@/content/server-error-core';
import { localeOfPath, SITE_HTML_LANG } from '@/content/site-locale';
import { recoverFromChunkLoadError } from '@/lib/errors/chunk-load-recovery.client';
import { attempt, readText } from '@/lib/errors/read-thrown';
import { ErrorEmail } from './ErrorEmail';
import { ErrorHeading } from './ErrorHeading.client';
import type { RouteErrorProps } from './ErrorPages.client';
import { ERROR_MAIN_CLASS } from './error-main';

const FALLBACK_MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

function StaticServerError({
  content,
  retry,
  digest,
}: Pick<RouteErrorProps, 'retry'> & { content: ServerErrorCore; digest?: string | undefined }) {
  return (
    <PageMain className={ERROR_MAIN_CLASS}>
      <ErrorHeading>{content.code}</ErrorHeading>
      <div className="err-log" role="alert">
        <p className="err-text">{content.message}</p>
      </div>
      <div className="err-actions">
        <button type="button" className="btn" data-variant="primary" onClick={retry}>
          {content.retryLabel}
        </button>
        <a className="btn" data-variant="secondary" href={content.home.href}>
          {content.home.label}
        </a>
      </div>
      <ErrorEmail />
      {digest ? (
        <p className="err-ref">
          {content.refLabel} <code className="select-all">{digest}</code>
        </p>
      ) : null}
    </PageMain>
  );
}

export function GlobalErrorPage({ error, retry }: RouteErrorProps) {
  const locale = localeOfPath(usePathname());

  useEffect(() => {
    attempt(() => recoverFromChunkLoadError(error));
    import('@/lib/errors/report-global-error.client')
      .then(({ reportGlobalError }) => reportGlobalError(error))
      .catch(() => undefined);
  }, [error]);

  return (
    <html lang={SITE_HTML_LANG[locale]}>
      <body style={{ fontFamily: FALLBACK_MONO_FONT }}>
        <StaticServerError
          content={serverErrorCore[locale]}
          retry={retry}
          digest={readText(error, 'digest')}
        />
      </body>
    </html>
  );
}
