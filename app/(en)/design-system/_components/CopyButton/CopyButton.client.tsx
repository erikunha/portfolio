'use client';
import type { ButtonHTMLAttributes } from 'react';
import { copyFeedbackEn } from '@/content/copy-button';
import type { CopyFeedback } from '@/content/footer.schema';
import { cn } from '@/lib/class-names/cn';
import {
  COPY_STATUS,
  type CopyStatus,
  useCopyFeedback,
} from '@/lib/hooks/use-copy-feedback.client';

const FEEDBACK_BY_STATUS: Record<CopyStatus, CopyFeedback> = {
  [COPY_STATUS.Idle]: copyFeedbackEn.idle,
  [COPY_STATUS.Pending]: copyFeedbackEn.idle,
  [COPY_STATUS.Copied]: copyFeedbackEn.success,
  [COPY_STATUS.Failed]: copyFeedbackEn.failure,
  [COPY_STATUS.Unavailable]: copyFeedbackEn.unavailable,
};

type CopyButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { text: string };

export function CopyButton({
  text,
  className,
  onClick,
  type = 'button',
  ...rest
}: CopyButtonProps) {
  const { status, attempt, copy } = useCopyFeedback();
  const feedback = FEEDBACK_BY_STATUS[status];

  return (
    <>
      <button
        data-variant="quiet"
        {...rest}
        type={type}
        className={cn('btn copy-btn', className)}
        onClick={async (event) => {
          onClick?.(event);
          if (!event.defaultPrevented) await copy(text);
        }}
      >
        {feedback.label}
      </button>
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        <span key={attempt}>{feedback.message}</span>
      </span>
    </>
  );
}
