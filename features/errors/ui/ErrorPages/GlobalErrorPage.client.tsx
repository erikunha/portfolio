'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useId } from 'react';
import { PageMain } from '@/components/PageMain';
import { type ServerErrorPageCopy, serverErrorPage } from '@/content/server-error-page';
import { localeOfPath, SITE_HTML_LANG } from '@/content/site-locale-core';
import { readText } from '@/lib/errors/read-thrown';
import { requestChunkRecovery } from '@/lib/errors/request-chunk-recovery.client';
import { requestGlobalReport } from '@/lib/errors/request-global-report.client';
import { ErrorEmail } from './ErrorEmail';
import { ErrorHeading } from './ErrorHeading.client';
import type { RouteErrorProps } from './ErrorPages.client';
import { ErrorSentence } from './ErrorSentence';
import { ERROR_MAIN_CLASS } from './error-main';

const FALLBACK_MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const DEVICE_WIDTH_VIEWPORT = 'width=device-width, initial-scale=1';

function StaticServerError({
  content,
  retry,
  digest,
}: Pick<RouteErrorProps, 'retry'> & { content: ServerErrorPageCopy; digest?: string | undefined }) {
  const codeId = useId();
  const warningId = useId();
  return (
    <PageMain className={`${ERROR_MAIN_CLASS} err-main-bare`}>
      <p className="sr-only" id={codeId}>
        {content.codeLabel}
      </p>
      <div aria-hidden="true" className="err-code">
        {content.code}
      </div>
      <ErrorHeading describedBy={`${codeId} ${warningId}`}>{content.title}</ErrorHeading>
      <ErrorSentence parts={content.sentence} onRetry={retry} />
      <p id={warningId} className="err-warning" data-dry="">
        {content.warning}
      </p>
      <div className="err-contact">
        <ErrorEmail label={content.mailLabel} />
        {digest ? (
          <p className="err-ref" data-dry="">
            {content.refLabel} <code className="select-all">{digest}</code>
          </p>
        ) : null}
      </div>
    </PageMain>
  );
}

export function GlobalErrorPage({ error, retry }: RouteErrorProps) {
  const locale = localeOfPath(usePathname());

  useEffect(() => {
    requestChunkRecovery(error);
    requestGlobalReport(error);
  }, [error]);

  return (
    <html lang={SITE_HTML_LANG[locale]}>
      <body style={{ fontFamily: FALLBACK_MONO_FONT }}>
        <title>{serverErrorPage[locale].metaTitle}</title>
        <meta name="viewport" content={DEVICE_WIDTH_VIEWPORT} />
        <StaticServerError
          content={serverErrorPage[locale]}
          retry={retry}
          digest={readText(error, 'digest')}
        />
      </body>
    </html>
  );
}
