import { type JSX, useId } from 'react';
import { CompanyLink } from '@/components/CompanyLink';
import {
  IconGitLog,
  IconMapPin,
  IconWorkHybrid,
  IconWorkOnSite,
  IconWorkRemote,
} from '@/components/Icons';
import { companyLabel } from '@/content/display-labels';
import { FACT_SEPARATOR } from '@/content/fact-separator';
import { careerCopy, careerEntries } from '@/content/git-log';
import type { WorkMode } from '@/content/schemas';
import type { SiteLocale } from '@/content/site-locale';
import { CommandText } from '@/features/home/career/ui/CommandText';
import { CredentialsSection } from '@/features/home/career/ui/CredentialsSection';
import { deferProps } from '@/lib/dom/defer-props';

const CAREER_LOG_TEST_ID = 'career-log';

const WORK_MODE_ICONS: Record<WorkMode, () => JSX.Element> = {
  remote: IconWorkRemote,
  hybrid: IconWorkHybrid,
  'on-site': IconWorkOnSite,
};

function ModeIcon({ mode }: { mode: WorkMode }) {
  const Icon = WORK_MODE_ICONS[mode];
  return <Icon />;
}

export function GitLogContent({ locale }: { locale: SiteLocale }) {
  const copy = careerCopy[locale];
  return (
    <div className="career-log" data-testid={CAREER_LOG_TEST_ID}>
      <p className="career-command">
        <span>{copy.prompt}</span> <CommandText>{copy.command}</CommandText>
      </p>
      <ol className="career-commits">
        {careerEntries(locale).map((entry) => (
          <li key={entry.shortHash}>
            <span className="career-graph" aria-hidden="true">
              {copy.graph}
            </span>
            <p className="career-head">
              <span className="career-hash" aria-hidden="true">
                {entry.shortHash}
              </span>{' '}
              <span className="career-decoration" aria-hidden="true">
                {entry.deco}
              </span>{' '}
              <strong className="career-company">
                <CompanyLink href={entry.companyUrl} locale={locale}>
                  {companyLabel(locale, entry.displayBrand)}
                </CompanyLink>
                {entry.displayDetail}
              </strong>{' '}
              <strong className="career-role">{entry.displayRole}</strong>{' '}
              <span className="career-meta">
                <span className="career-location">
                  <span className="sr-only">{`${entry.displayPlace}, ${entry.displayMode}`}</span>
                  <span className="career-place" aria-hidden="true">
                    <IconMapPin />
                    {entry.displayPlace}
                  </span>
                  <span className="career-separator" aria-hidden="true">
                    {FACT_SEPARATOR}
                  </span>
                  <span className="career-mode" aria-hidden="true">
                    <ModeIcon mode={entry.workMode} />
                    {entry.displayMode}
                  </span>
                </span>
                <span className="career-meta-separator" aria-hidden="true">
                  {FACT_SEPARATOR.trim()}
                </span>
                <span className="career-period">{entry.date}</span>
              </span>
            </p>
            <p className="career-body">{entry.body.join(' ')}</p>
            <span className="career-graph-gap" aria-hidden="true">
              {copy.pipe}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function GitLogSection({ locale, defer }: { locale: SiteLocale; defer?: boolean }) {
  const headingId = useId();
  const copy = careerCopy[locale];
  return (
    <section
      id="sec-git-log"
      tabIndex={-1}
      aria-labelledby={headingId}
      {...deferProps(defer, 'career-section')}
    >
      <header className="career-header">
        <h2 id={headingId}>
          <span data-type-reveal suppressHydrationWarning>
            {copy.heading}
          </span>
          <span className="career-icon" aria-hidden="true">
            <IconGitLog />
          </span>
          <span className="career-header-command" aria-hidden="true">
            {copy.headerCommand}
          </span>
          <span className="career-header-command-mobile" aria-hidden="true">
            <CommandText>{copy.mobileHeaderCommand}</CommandText>
          </span>
        </h2>
      </header>
      <div className="module-body-content">
        <GitLogContent locale={locale} />
        <CredentialsSection id="sec-credentials" communityId="sec-community" locale={locale} />
        <a className="career-cv" href={copy.cvHref}>
          {copy.cvLabel}
        </a>
      </div>
    </section>
  );
}
