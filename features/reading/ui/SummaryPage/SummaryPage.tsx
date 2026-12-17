import { BREAK_AFTER, BreakAfter } from '@/components/BreakAfter';
import { CompanyMention } from '@/components/CompanyLink';
import { KeepTail } from '@/components/KeepTail';
import { readingViews, summaryDocument } from '@/content/reading-views';
import type { SiteLocale } from '@/content/site-locale';
import { StatTile } from '@/design-system';
import { ReadingActions } from '@/features/reading/ui/ReadingActions';
import { ReadingSection } from '@/features/reading/ui/ReadingSection';
import { ReadingShell } from '@/features/reading/ui/ReadingShell';
import { keepTail } from '@/lib/format/keep-tail';

const sectionId = (key: string) => `summary-${key}`;
export function SummaryPage({ locale }: { locale: SiteLocale }) {
  const { summary } = readingViews[locale];
  const doc = summaryDocument[locale];
  const cvPath = readingViews[locale].cv.path;
  return (
    <ReadingShell locale={locale} route={readingViews[locale].summary.path}>
      <section aria-labelledby={sectionId('who')}>
        <h1 id={sectionId('who')} className="reading-name">
          {doc.name}
        </h1>
        <p className="reading-role">
          <KeepTail>{doc.tagline}</KeepTail>
        </p>
        <p className="reading-meta">
          <KeepTail>{doc.technologyLine}</KeepTail>
        </p>
        <p className="reading-meta">
          <CompanyMention
            text={keepTail(doc.context)}
            company={doc.employer.name}
            href={doc.employer.url}
            locale={locale}
          />
        </p>
      </section>

      <section className="reading-stats mt-6" aria-label={summary.statsLabel}>
        {doc.stats.map((stat) => (
          <StatTile
            key={stat.label}
            value={stat.value}
            label={keepTail(stat.label)}
            variant="display"
          />
        ))}
      </section>

      <ReadingActions
        locale={locale}
        className="mt-6"
        secondary={{ href: cvPath, label: summary.cvLinkLabel }}
      />

      <div className="reading-split">
        <ReadingSection id={sectionId('projects')} heading={summary.headings.projects}>
          <ul className="reading-projects">
            {doc.projects.map((project) => (
              <li key={project.name} className="reading-project">
                <h3 className="reading-project-name">{project.name}</h3>
                <p className="reading-project-metric">
                  <span>{project.label}</span>{' '}
                  <b>
                    <KeepTail>{project.value}</KeepTail>
                  </b>
                </p>
                <p className="reading-project-text">
                  <KeepTail>{project.description}</KeepTail>
                </p>
              </li>
            ))}
          </ul>
        </ReadingSection>

        <div className="reading-side">
          <ReadingSection id={sectionId('stack')} heading={summary.headings.stack}>
            <ul className="reading-chips" aria-label={summary.stackLabels.core}>
              {summary.stack.core.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <ul className="reading-chips reading-chips--ai" aria-label={summary.stackLabels.ai}>
              {summary.stack.ai.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </ReadingSection>

          <ReadingSection id={sectionId('contact')} heading={summary.headings.contact}>
            <p className="reading-actions-inline">
              <a href={`mailto:${doc.email}`}>
                <BreakAfter chars={BREAK_AFTER.email}>{doc.email}</BreakAfter>
              </a>
            </p>
            <p className="reading-meta">
              <KeepTail>{doc.languages}</KeepTail>
            </p>
          </ReadingSection>
        </div>
      </div>
    </ReadingShell>
  );
}
