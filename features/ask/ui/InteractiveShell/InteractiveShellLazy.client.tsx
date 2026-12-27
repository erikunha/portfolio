'use client';

import { lazy, useEffect } from 'react';
import { LazyIsland } from '@/components/LazyIsland';
import type { ShellUi } from '@/content/shell-ui';
import type { TerminalChrome } from '@/content/shell-ui.schema';
import type { SiteLocale } from '@/content/site-locale';
import { ShellEmail } from './ShellEmail';

export type InteractiveShellProps = {
  locale: SiteLocale;
  ui: ShellUi;
  chrome: TerminalChrome;
  loadingLabel: string;
};

export const SHELL_MIN_HEIGHT = 'var(--island-min-height)';

const ShellComponent = lazy(() =>
  import('./InteractiveShell.client').then((m) => ({ default: m.InteractiveShell })),
);

export function InteractiveShellLazy({ loadingLabel, ...props }: InteractiveShellProps) {
  useEffect(() => {
    const whenIdle = window.requestIdleCallback ?? window.setTimeout;
    whenIdle(() =>
      import('./shell-answers.client').then(({ prefetchShellAnswers }) =>
        prefetchShellAnswers(props.locale),
      ),
    );
  }, [props.locale]);

  return (
    <>
      <LazyIsland
        locale={props.locale}
        minHeight={SHELL_MIN_HEIGHT}
        loading={
          <div
            className="shell-loading"
            role="status"
            aria-busy="true"
            aria-label={loadingLabel}
            data-testid="shell-loading"
          />
        }
      >
        <ShellComponent {...props} />
      </LazyIsland>
      <noscript>
        <p className="shell-nojs" data-testid="shell-nojs">
          {props.ui.noscript} <ShellEmail ui={props.ui} />
        </p>
      </noscript>
    </>
  );
}
