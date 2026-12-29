'use client';

import type { ReactNode } from 'react';
import { linksUi } from '@/content/links-ui';
import {
  COPY_STATUS,
  type CopyStatus,
  useCopyFeedback,
} from '@/lib/hooks/use-copy-feedback.client';
import { LineContent } from '../LineContent';
import { IconCopy } from '../LinkIcons';

type CopyLabels = {
  idleLabel: string;
  doneLabel: string;
  failedLabel: string;
  failedMessage: string;
};

type CopyView = {
  shown: keyof Omit<CopyLabels, 'failedMessage'>;
  spoken: keyof CopyLabels | null;
  prompt: string;
};

const IDLE_VIEW: CopyView = { shown: 'idleLabel', spoken: null, prompt: '' };
const DONE_VIEW: CopyView = {
  shown: 'doneLabel',
  spoken: 'doneLabel',
  prompt: linksUi.prompt,
};
const FAILED_VIEW: CopyView = {
  shown: 'failedLabel',
  spoken: 'failedMessage',
  prompt: linksUi.prompt,
};

const COPY_VIEW: Record<CopyStatus, CopyView> = {
  [COPY_STATUS.Idle]: IDLE_VIEW,
  [COPY_STATUS.Pending]: IDLE_VIEW,
  [COPY_STATUS.Copied]: DONE_VIEW,
  [COPY_STATUS.Failed]: FAILED_VIEW,
  [COPY_STATUS.Unavailable]: FAILED_VIEW,
};

export type CopyLinkButtonProps = CopyLabels & {
  url: string;
  host: ReactNode;
};

export function CopyLinkButton({ url, host, ...labels }: CopyLinkButtonProps) {
  const { status, copy } = useCopyFeedback({ resetOnFailure: true });
  const view = COPY_VIEW[status];

  return (
    <>
      <button
        type="button"
        onClick={async () => {
          await copy(url);
        }}
        className="links-line"
      >
        <LineContent
          glyph={<IconCopy />}
          label={`${view.prompt}${labels[view.shown]}`}
          host={host}
          arrow={linksUi.copyGlyph}
        />
      </button>
      <span className="sr-only" role="status">
        {view.spoken ? labels[view.spoken] : ''}
      </span>
    </>
  );
}
