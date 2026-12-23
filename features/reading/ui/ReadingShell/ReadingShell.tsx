import type { ReactNode } from 'react';
import { PageMain } from '@/components/PageMain';

const MAIN_CLASS = 'page-container page-main';

export function ReadingShell({ children }: { children: ReactNode }) {
  return (
    <div className="reading-view">
      <PageMain className={MAIN_CLASS}>
        <div className="reading-doc">{children}</div>
      </PageMain>
    </div>
  );
}
