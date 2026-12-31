import type { CSSProperties } from 'react';
import { ExternalLink } from '@/components/ExternalLink';
import { IconGitLog } from '@/components/Icons';
import { Module } from '@/components/Module';
import {
  formatCount,
  formatMonth,
  formatMonthYear,
  fullDay,
  githubCity,
  githubPullsUrl,
  monthAndYear,
} from '@/content/github-city';
import { SECTION_LABELS } from '@/content/section-labels';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { windowStart } from '@/features/home/github/model/city-record';
import {
  type CityPull,
  type CitySnapshot,
  cityTotals,
  latestMerged,
  parseCitySnapshot,
} from '@/features/home/github/model/city-snapshot';
import { type CityEdition, committedEdition } from '@/features/home/github/server/city-source';
import { CityCanvasLazy } from '@/features/home/github/ui/CityCanvas';

export const LATEST_LIMIT = 10;

const SHARE_PROPERTY = '--share';
const SHARE_STEPS = 100;

function PullList({
  locale,
  id,
  title,
  pulls,
}: {
  locale: SiteLocale;
  id: string;
  title: string;
  pulls: readonly CityPull[];
}) {
  const titleLang = locale === SITE_LOCALE.en ? undefined : SITE_LOCALE.en;
  return (
    <div>
      <p id={id}>{title}</p>
      <ul aria-labelledby={id} lang={titleLang} translate="no" data-from-feed="">
        {pulls.map((entry) => (
          <li key={`${entry.repo}#${entry.number}`}>{`#${entry.number} ${entry.title ?? ''}`}</li>
        ))}
      </ul>
    </div>
  );
}

export function GithubContent({
  locale,
  snapshot,
  version,
}: {
  locale: SiteLocale;
  snapshot: CitySnapshot;
  version: string;
}) {
  const copy = githubCity[locale];
  const totals = cityTotals(snapshot);
  const open = snapshot.pulls.filter((entry) => entry.open);
  const fixes = snapshot.pulls.filter((entry) => !entry.open && entry.category === 'fix');
  const latest = latestMerged(snapshot, LATEST_LIMIT);
  const busiest = Math.max(1, ...totals.perMonth.map(({ merged }) => merged));
  const since = windowStart(snapshot.until);
  const cutNote = { start: copy.from(since), end: copy.to(snapshot.until) };
  const [first] = totals.perMonth;
  const monthsTitle =
    first && first.month > since.slice(0, first.month.length)
      ? `${copy.monthsTitle}, ${copy.noneBefore(formatMonthYear(locale, first.month))}`
      : copy.monthsTitle;
  return (
    <div className="github-city">
      <div className="github-city-head" data-city-head="" data-city-shade="">
        <h3>
          {copy.headline[0]}
          <br />
          {copy.headline[1]}
        </h3>
        <p className="github-city-range">
          <span aria-hidden="true">
            <span>{monthAndYear(locale, since)} -</span>{' '}
            <span>{monthAndYear(locale, snapshot.until)}</span>
          </span>
          <span className="sr-only">
            {copy.spokenRange(fullDay(locale, since), fullDay(locale, snapshot.until))}
          </span>
        </p>
      </div>
      <div className="github-city-stage" data-drawing-layer="">
        <CityCanvasLazy locale={locale} version={version} how={copy.how} />
      </div>
      <div className="github-city-copy" data-city-copy="">
        <p className="github-city-total">
          <b>{formatCount(locale, totals.merged)}</b> <span>{copy.unit}</span>
        </p>
        <ol className="github-city-months" aria-label={monthsTitle}>
          {totals.perMonth.map(({ month, merged, partial }) => (
            <li
              key={month}
              {...(merged === 0 && { 'data-empty': true })}
              {...(partial && { 'data-partial': true })}
              style={
                {
                  [SHARE_PROPERTY]: Math.round((merged / busiest) * SHARE_STEPS) / SHARE_STEPS,
                } as CSSProperties
              }
            >
              <span>{formatMonth(locale, month)}</span>
              <small className="sr-only">{` ${month.slice(0, 'YYYY'.length)}`}</small>
              {partial ? <small className="sr-only">{` ${cutNote[partial]}`}</small> : null}
              <b>{formatCount(locale, merged)}</b>
            </li>
          ))}
        </ol>
        <dl>
          {(
            [
              ['commits', copy.commits, totals.commits],
              ['checks', copy.checks, totals.checks],
              ['fixes', copy.fixes, fixes.length],
            ] as const
          ).map(([key, label, value]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{formatCount(locale, value)}</dd>
            </div>
          ))}
          {totals.diff ? (
            <>
              <div className="github-city-diff">
                <dt>{copy.added}</dt>
                <dd>{`+${formatCount(locale, totals.diff.additions)}`}</dd>
              </div>
              <div className="github-city-diff">
                <dt>{copy.removed}</dt>
                <dd>{`-${formatCount(locale, totals.diff.deletions)}`}</dd>
              </div>
            </>
          ) : (
            <div className="github-city-diff">
              <dt>{copy.changed}</dt>
              <dd>{formatCount(locale, totals.linesChanged)}</dd>
            </div>
          )}
        </dl>
        <ExternalLink href={githubPullsUrl(since, snapshot.until)}>
          {copy.link}
          <span className="sr-only"> {copy.disclosure}</span>
        </ExternalLink>
      </div>
      <div className="sr-only">
        {open.length > 0 ? (
          <PullList locale={locale} id="github-open" title={copy.openTitle} pulls={open} />
        ) : null}
        <PullList locale={locale} id="github-latest" title={copy.latestTitle} pulls={latest} />
      </div>
    </div>
  );
}

export function GithubSection({
  locale,
  edition = committedEdition,
}: {
  locale: SiteLocale;
  edition?: CityEdition;
}) {
  const copy = githubCity[locale];
  return (
    <Module
      id="sec-github"
      variant="see-through"
      header={copy.command}
      mobileHeader={copy.mobileCommand}
      name={SECTION_LABELS[locale]['sec-github']}
      icon={<IconGitLog />}
    >
      <GithubContent
        locale={locale}
        snapshot={parseCitySnapshot(edition.file)}
        version={edition.version}
      />
    </Module>
  );
}
