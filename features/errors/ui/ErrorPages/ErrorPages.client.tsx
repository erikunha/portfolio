'use client';

import { useEffect, useId } from 'react';
import { PageMain } from '@/components/PageMain';
import type { ErrorsContent } from '@/content/errors.schema';
import { WaterNumber } from '@/features/errors/ui/WaterNumber/WaterNumber500';
import { reportClientError } from '@/lib/errors/report-client-error.client';
import { requestChunkRecovery } from '@/lib/errors/request-chunk-recovery.client';
import { COPY_STATUS, useCopyFeedback } from '@/lib/hooks/use-copy-feedback.client';
import { ErrorEmail } from './ErrorEmail';
import { ErrorHeading } from './ErrorHeading.client';
import { ErrorSentence } from './ErrorSentence';
import { ERROR_MAIN_CLASS } from './error-main';

const COPIED_RESET_MS = 2000;

const REF_EDGE_CHARS = 4;
const REF_ELLIPSIS = '...';
export function ellipsizeRef(id: string): string {
  if (id.length <= REF_EDGE_CHARS * 2 + REF_ELLIPSIS.length) return id;
  return `${id.slice(0, REF_EDGE_CHARS)}${REF_ELLIPSIS}${id.slice(-REF_EDGE_CHARS)}`;
}

export function useErrorReport(prefix: string, error: Error): void {
  useEffect(() => {
    reportClientError(prefix, error);
    requestChunkRecovery(error);
  }, [prefix, error]);
}

function useDocumentTitle(title: string): void {
  useEffect(() => {
    const before = document.title;
    document.title = title;
    return () => {
      if (document.title === title) document.title = before;
    };
  }, [title]);
}

function ErrorReference({
  digest,
  content,
}: {
  digest: string;
  content: ErrorsContent['serverError'];
}) {
  const { status, copy } = useCopyFeedback({ resetMs: COPIED_RESET_MS });
  const failed = status === COPY_STATUS.Failed || status === COPY_STATUS.Unavailable;
  const copied = status === COPY_STATUS.Copied ? content.copiedAnnouncement : '';
  const message = failed ? `${content.refLabel} ${digest}` : copied;

  return (
    <p className="err-ref" data-dry="">
      <span>
        {content.refLabel} <code title={digest}>{ellipsizeRef(digest)}</code>
      </span>
      <button
        type="button"
        className="btn copy-btn"
        data-variant="quiet"
        onClick={() => copy(digest)}
      >
        <span>{content.copyLabel}</span>
      </button>
      <span className={message ? 'err-ref-status' : 'sr-only'} role="status">
        {message}
      </span>
    </p>
  );
}

export interface RouteErrorProps {
  error: Error & { digest?: string };
  retry: () => void;
}

export function ServerErrorMain({
  retry,
  content,
  digest,
}: Pick<RouteErrorProps, 'retry'> & {
  content: ErrorsContent['serverError'];
  digest?: string | undefined;
}) {
  const codeId = useId();
  const warningId = useId();
  useDocumentTitle(content.metaTitle);
  return (
    <PageMain className={`${ERROR_MAIN_CLASS} err-main-500`}>
      <p className="sr-only" id={codeId}>
        {content.codeLabel}
      </p>
      <WaterNumber code="500" />
      <ErrorHeading describedBy={`${codeId} ${warningId}`}>{content.title}</ErrorHeading>
      <ErrorSentence parts={content.sentence} onRetry={retry} />
      <p id={warningId} className="err-warning" data-dry="">
        {content.warning}
      </p>
      <div className="err-contact">
        <ErrorEmail label={content.mailLabel} />
        {digest ? <ErrorReference digest={digest} content={content} /> : null}
      </div>
    </PageMain>
  );
}
