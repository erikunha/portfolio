import { BREAK_AFTER, BreakAfter } from '@/components/BreakAfter';
import { CompanyLink } from '@/components/CompanyLink';
import { ExternalLink, externalLinkProps } from '@/components/ExternalLink';
import { KeepTail } from '@/components/KeepTail';
import { cvDocument, cvJsonLdByLocale, readingViews } from '@/content/reading-views';
import type { SiteLocale } from '@/content/site-locale';
import { ProfilePageJsonLd } from '@/features/reading/ui/ProfilePageJsonLd';
import { ReadingActions } from '@/features/reading/ui/ReadingActions';
import { ReadingSection } from '@/features/reading/ui/ReadingSection';
import { ReadingShell } from '@/features/reading/ui/ReadingShell';
import { SeparatorText } from '@/features/reading/ui/SeparatorText/SeparatorText';

const sectionId = (key: string) => `cv-${key}`;
const NEW_TAB_NOTE_ID = 'cv-new-tab-note';
const SKILL_SEPARATOR = ' · ';

function Rows({ rows }: { rows: { key: string; label: string; value: string }[] }) {
  return (
    <ul className="reading-rows">
      {rows.map((row) => (
        <li key={row.key}>
          <span className="reading-row-key">
            <KeepTail>{row.label}</KeepTail>
          </span>
          <span className="reading-row-value">
            <KeepTail>{row.value}</KeepTail>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function CvPage({ locale }: { locale: SiteLocale }) {
  const { shared, cv } = readingViews[locale];
  const document_ = cvDocument[locale];
  const summaryPath = readingViews[locale].summary.path;
  return (
    <ReadingShell>
      <ProfilePageJsonLd node={cvJsonLdByLocale[locale]} route={cv.path} />
      <header>
        <h1 className="reading-name">{document_.name}</h1>
        <p className="reading-role">
          <KeepTail>{document_.role}</KeepTail>
        </p>
        <p className="reading-meta">
          <KeepTail>{document_.location}</KeepTail>
        </p>
        <ul className="reading-links">
          {document_.links.map((link) => (
            <li key={link.href}>
              <a href={link.href} {...externalLinkProps(link.external)}>
                {link.label}
                {link.external ? <span className="sr-only"> {shared.newTabHint}</span> : null}
              </a>
            </li>
          ))}
        </ul>
        <ReadingActions
          locale={locale}
          className="mt-4"
          secondary={{ href: summaryPath, label: cv.summaryLinkLabel }}
        />
      </header>

      <div className="reading-split reading-split--flow">
        <div className="reading-main">
          <ReadingSection id={sectionId('summary')} heading={cv.headings.summary}>
            <p>
              <KeepTail>{document_.summary}</KeepTail>
            </p>
          </ReadingSection>

          <ReadingSection id={sectionId('skills')} heading={cv.headings.skills}>
            <dl className="reading-skills">
              {document_.skills.map((group) => (
                <div key={group.label} className="reading-skill">
                  <dt>{group.label}</dt>
                  <dd>
                    <KeepTail>{group.items.join(SKILL_SEPARATOR)}</KeepTail>
                  </dd>
                </div>
              ))}
            </dl>
          </ReadingSection>

          <ReadingSection id={sectionId('experience')} heading={cv.headings.experience}>
            <span id={NEW_TAB_NOTE_ID} className="sr-only">
              {shared.newTabHint}
            </span>
            {document_.experience.map((job) => (
              <article key={job.key} className="reading-entry">
                <h3 data-type-reveal suppressHydrationWarning>
                  <CompanyLink href={job.companyUrl} locale={locale} describedBy={NEW_TAB_NOTE_ID}>
                    {job.company}
                  </CompanyLink>
                </h3>
                <p className="reading-meta">
                  <KeepTail>{job.meta}</KeepTail>
                </p>
                {job.context ? (
                  <p>
                    <KeepTail>{job.context}</KeepTail>
                  </p>
                ) : null}
                <ul>
                  {job.bullets.map((bullet) => (
                    <li key={bullet}>
                      <KeepTail>{bullet}</KeepTail>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </ReadingSection>

          <ReadingSection id={sectionId('projects')} heading={document_.projects.heading}>
            <dl className="reading-skills">
              {document_.projects.entries.map((project) => (
                <div key={project.name} className="reading-skill">
                  <dt>
                    <ExternalLink href={project.href}>
                      {project.name}
                      <span className="sr-only"> {shared.newTabHint}</span>
                    </ExternalLink>
                  </dt>
                  <dd>
                    <KeepTail>{project.text}</KeepTail>
                  </dd>
                </div>
              ))}
            </dl>
          </ReadingSection>

          <ReadingSection id={sectionId('education')} heading={cv.headings.education}>
            <Rows rows={document_.education} />
          </ReadingSection>

          <ReadingSection id={sectionId('community')} heading={cv.headings.community}>
            <article className="reading-entry">
              <h3>
                {document_.community.href ? (
                  <ExternalLink href={document_.community.href}>
                    <SeparatorText>{document_.community.heading}</SeparatorText>
                    <span className="sr-only"> {shared.newTabHint}</span>
                  </ExternalLink>
                ) : (
                  <SeparatorText>{document_.community.heading}</SeparatorText>
                )}
              </h3>
              <ul>
                {document_.community.bullets.map((bullet) => (
                  <li key={bullet}>
                    <KeepTail>{bullet}</KeepTail>
                  </li>
                ))}
              </ul>
              <p className="reading-meta">
                <KeepTail>{document_.community.status}</KeepTail>
              </p>
            </article>
          </ReadingSection>
        </div>

        <div className="reading-side">
          <ReadingSection id={sectionId('certifications')} heading={cv.headings.certifications}>
            <Rows rows={document_.certifications} />
          </ReadingSection>

          <ReadingSection id={sectionId('contact')} heading={cv.headings.contact}>
            <p className="reading-meta">
              <KeepTail>{document_.languages}</KeepTail>
            </p>
            <p className="reading-actions-inline">
              <ExternalLink
                className="reading-cta"
                href={shared.hire.href}
                aria-label={shared.hire.ariaLabel}
              >
                {shared.hire.label}
              </ExternalLink>
              <a href={`mailto:${document_.email}`}>
                <BreakAfter chars={BREAK_AFTER.email}>{document_.email}</BreakAfter>
              </a>
            </p>
          </ReadingSection>
        </div>
      </div>
    </ReadingShell>
  );
}
