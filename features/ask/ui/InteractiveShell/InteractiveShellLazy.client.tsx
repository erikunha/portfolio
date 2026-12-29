'use client';

import { lazy, useEffect } from 'react';
import { OnDemandIsland } from '@/components/LazyIsland';
import type { ShellUi } from '@/content/shell-ui';
import type { TerminalChrome } from '@/content/shell-ui.schema';
import type { SiteLocale } from '@/content/site-locale';
import { createIslandGate } from '@/lib/dom/island-gate';
import { ShellEmail } from './ShellEmail';
import { prefetchShellAnswers } from './shell-answers.client';
import { runWhenIdle } from './when-idle.client';

export type InteractiveShellProps = {
  locale: SiteLocale;
  ui: ShellUi;
  chrome: TerminalChrome;
  loadingLabel: string;
};

export const SHELL_MIN_HEIGHT = 'var(--island-min-height)';

const shellGate = createIslandGate();

const ShellComponent = lazy(() =>
  shellGate.load(() =>
    import('./InteractiveShell.client').then((m) => ({ default: m.InteractiveShell })),
  ),
);

export function InteractiveShellLazy({
  loadingLabel,
  hostId,
  ...props
}: InteractiveShellProps & { hostId: string }) {
  useEffect(() => runWhenIdle(async () => prefetchShellAnswers(props.locale)), [props.locale]);

  return (
    <>
      <OnDemandIsland
        gate={shellGate}
        hostId={hostId}
        name="terminal"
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
      </OnDemandIsland>
      <noscript>
        <p className="shell-nojs" data-testid="shell-nojs">
          {props.ui.noscript} <ShellEmail ui={props.ui} />
        </p>
      </noscript>
    </>
  );
}
