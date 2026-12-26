import type { ComponentPropsWithoutRef } from 'react';
import { BREAK_AFTER, BreakAfter } from '@/components/BreakAfter';

const FENCED_BLOCK_CLASS = /(^|\s)language-/;
const CODE_PIECE_CLASS = 'ds-code-piece';
const BETWEEN_RUNS = /[\s_./:[>]+/;
const LONGEST_KEPT_RUN = 24;

function keptWhole(code: string) {
  const fits = code.split(BETWEEN_RUNS).every((run) => run.length <= LONGEST_KEPT_RUN);
  return fits ? { pieceClassName: CODE_PIECE_CLASS } : {};
}

export function InlineCode({ children, className, ...props }: ComponentPropsWithoutRef<'code'>) {
  const fenced = className !== undefined && FENCED_BLOCK_CLASS.test(className);
  return (
    <code className={className} {...props}>
      {typeof children === 'string' && !fenced ? (
        <BreakAfter chars={BREAK_AFTER.code} {...keptWhole(children)}>
          {children}
        </BreakAfter>
      ) : (
        children
      )}
    </code>
  );
}
