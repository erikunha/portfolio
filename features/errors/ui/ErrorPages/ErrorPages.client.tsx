'use client';

import { useEffect, useState } from 'react';
import { PageMain } from '@/components/PageMain';
import type { ErrorsContent } from '@/content/schemas';
import { Button } from '@/design-system/components/Button';
import { recoverFromChunkLoadError } from '@/lib/errors/chunk-load-recovery.client';
import { attempt } from '@/lib/errors/read-thrown';
import { reportClientError } from '@/lib/errors/report-client-error.client';
import { COPY_STATUS, useCopyFeedback } from '@/lib/hooks/use-copy-feedback.client';
import { ErrorEmail } from './ErrorEmail';
import { ErrorHeading } from './ErrorHeading.client';
import { ERROR_MAIN_CLASS } from './error-main';

const COPIED_RESET_MS = 2000;

const REF_EDGE_CHARS = 4;
const REF_ELLIPSIS = '...';
const BOOT_STAMP_PENDING = '--.---';
const BOOT_STAMP_DECIMALS = 3;
const MS_PER_SECOND = 1000;

export function ellipsizeRef(id: string): string {
  if (id.length <= REF_EDGE_CHARS * 2 + REF_ELLIPSIS.length) return id;
  return `${id.slice(0, REF_EDGE_CHARS)}${REF_ELLIPSIS}${id.slice(-REF_EDGE_CHARS)}`;
}

function bootStamp(elapsedMs: number): string {
  return (elapsedMs / MS_PER_SECOND).toFixed(BOOT_STAMP_DECIMALS);
}

export interface BootStamps {
  rendered: string;
  reported: string;
}

const PENDING_STAMPS: BootStamps = { rendered: BOOT_STAMP_PENDING, reported: BOOT_STAMP_PENDING };

export function useErrorReport(prefix: string, error: Error): BootStamps {
  const [stamps, setStamps] = useState(PENDING_STAMPS);
  useEffect(() => {
    const rendered = bootStamp(performance.now());
    reportClientError(prefix, error);
    attempt(() => recoverFromChunkLoadError(error));
    setStamps({ rendered, reported: bootStamp(performance.now()) });
  }, [prefix, error]);
  return stamps;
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
    <p className="err-ref">
      <span>
        {content.refLabel} <code title={digest}>{ellipsizeRef(digest)}</code>
      </span>
      <button
        type="button"
        className="btn copy-btn"
        data-variant="quiet"
        aria-label={content.copyAriaLabel}
        onClick={() => copy(digest)}
      >
        {content.copyLabel}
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
  stamps,
  digest,
}: Pick<RouteErrorProps, 'retry'> & {
  content: ErrorsContent['serverError'];
  stamps: BootStamps;
  digest?: string | undefined;
}) {
  return (
    <PageMain className={ERROR_MAIN_CLASS}>
      <ErrorHeading>{content.code}</ErrorHeading>
      <div className="err-log" role="alert">
        <div className="err-log-boot" aria-hidden="true">
          <p>{`[ ${stamps.rendered} ] ${content.bootRender}`}</p>
          <p>{`[ ${stamps.reported} ] ${content.bootReport}`}</p>
        </div>
        <p className="err-text">{content.message}</p>
      </div>
      <div className="err-actions">
        <Button onClick={retry}>{content.retryLabel}</Button>
        <Button as="a" variant="secondary" href={content.home.href}>
          {content.home.label}
        </Button>
      </div>
      <ErrorEmail />
      {digest ? <ErrorReference digest={digest} content={content} /> : null}
    </PageMain>
  );
}
