import { Fragment } from 'react';
import type { ErrorSentencePart } from '@/content/errors.schema';

export function ErrorSentence({
  parts,
  onRetry,
}: {
  parts: readonly ErrorSentencePart[];
  onRetry?: () => void;
}) {
  return (
    <p className="err-sentence" data-dry="">
      {parts.map(({ label, href, mark, gap, breakAfter }, index) => {
        const className = index === 0 ? 'err-say err-say-lead' : 'err-say';
        const said = (
          <>
            <span>{label}</span>
            {mark ? (
              <i className="err-say-mark" aria-hidden="true">
                {mark}
              </i>
            ) : null}
          </>
        );
        return (
          <Fragment key={label}>
            <span className="err-say-run">
              {href ? (
                <a className={className} href={href}>
                  {said}
                </a>
              ) : (
                <button type="button" className={className} onClick={onRetry}>
                  {said}
                </button>
              )}
            </span>
            {breakAfter ? <br /> : null}
            {gap}
          </Fragment>
        );
      })}
    </p>
  );
}
