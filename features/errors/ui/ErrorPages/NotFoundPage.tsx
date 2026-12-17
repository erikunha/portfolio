import { PageMain } from '@/components/PageMain';
import { SiteShell } from '@/components/SiteShell';
import { errorsContent } from '@/content/errors';
import type { SiteLocale } from '@/content/site-locale';
import { Button, TerminalPanel } from '@/design-system';
import { ErrorHeading } from './ErrorHeading.client';
import { ERROR_MAIN_CLASS } from './error-main';
import { RequestedPathCmdLine } from './RequestedPathCmdLine.client';

export function NotFoundPage({ locale }: { locale: SiteLocale }) {
  const { notFound } = errorsContent[locale];
  return (
    <SiteShell locale={locale}>
      <PageMain className={ERROR_MAIN_CLASS}>
        <ErrorHeading>{notFound.code}</ErrorHeading>
        <div className="@container">
          <TerminalPanel header={notFound.panelHeader}>
            <div className="p-panel">
              <RequestedPathCmdLine content={notFound} />
            </div>
          </TerminalPanel>
        </div>
        <nav aria-label={notFound.suggestionsNavLabel}>
          <p className="err-label">{notFound.suggestionsLabel}</p>
          <ul className="err-suggest">
            {notFound.suggestions.map((item) => (
              <li key={item.href}>
                <a className="err-link" href={item.href}>
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="err-actions">
          <Button as="a" variant="primary" href={notFound.home.href}>
            {notFound.home.label}
          </Button>
        </div>
      </PageMain>
    </SiteShell>
  );
}
