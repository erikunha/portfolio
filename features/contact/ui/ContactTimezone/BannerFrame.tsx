import type { ReactNode } from 'react';
import type { TimezonePanelCopy } from '@/content/contact';
import { fillCopy } from '@/content/contact-phrases';

const WIDEST_HOURS = 88;

export function BannerFrame({
  copy,
  children,
}: {
  copy: Pick<TimezonePanelCopy, 'loading' | 'status'>;
  children: ReactNode;
}) {
  return (
    <div
      className="ctz-banner"
      data-loading={copy.loading}
      data-off={fillCopy(copy.status.offHours, { hours: WIDEST_HOURS })}
    >
      <div>{children}</div>
    </div>
  );
}
