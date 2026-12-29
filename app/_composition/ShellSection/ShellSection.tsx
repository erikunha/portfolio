import { ErrorBoundary } from '@/components/ErrorBoundary';
import { IconShell } from '@/components/Icons';
import { Module } from '@/components/Module';
import { SECTION_LABELS } from '@/content/section-labels';
import { SECTION_ID } from '@/content/section-registry';
import { SHELL_MODULE_HEADER, SHELL_MODULE_MOBILE_HEADER } from '@/content/shell-section';
import { shellLoadingLabel, shellUi } from '@/content/shell-ui';
import type { SiteLocale } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { InteractiveShellLazy } from '@/features/ask/ui/InteractiveShell';

export function ShellSection({ locale }: { locale: SiteLocale }) {
  return (
    <Module
      id="sec-shell"
      header={SHELL_MODULE_HEADER}
      mobileHeader={SHELL_MODULE_MOBILE_HEADER}
      name={SECTION_LABELS[locale]['sec-shell']}
      icon={<IconShell />}
    >
      <ErrorBoundary locale={locale}>
        <InteractiveShellLazy
          hostId={SECTION_ID.shell}
          locale={locale}
          ui={shellUi[locale]}
          chrome={shellChrome[locale]}
          loadingLabel={shellLoadingLabel[locale]}
        />
      </ErrorBoundary>
    </Module>
  );
}
