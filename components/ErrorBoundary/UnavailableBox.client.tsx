'use client';

import type { CSSProperties } from 'react';
import { errorsClientContent } from '@/content/errors-client';
import type { SiteLocale } from '@/content/site-locale';

const MIN_HEIGHT_VAR = '--eb-min-height';

function reloadPage() {
  window.location.reload();
}

export function UnavailableBox({
  locale,
  minHeight,
  title,
  detail,
  retry,
  retrying,
}: {
  locale: SiteLocale;
  minHeight?: string | undefined;
  title?: string | undefined;
  detail?: string | undefined;
  retry?: (() => void) | undefined;
  retrying?: boolean;
}) {
  const copy = errorsClientContent[locale];
  const text = detail ?? (retry ? undefined : copy.componentExplanation);
  return (
    <div
      className="eb-fallback"
      role="alert"
      style={minHeight ? ({ [MIN_HEIGHT_VAR]: minHeight } as CSSProperties) : undefined}
    >
      <p className="eb-title">! {title ?? copy.componentUnavailable}</p>
      {text ? <p className="eb-text">{text}</p> : null}
      <button
        type="button"
        className="eb-reload"
        aria-disabled={retrying}
        onClick={retry ?? reloadPage}
      >
        {retry ? copy.retryLabel : copy.reloadLabel}
      </button>
    </div>
  );
}
