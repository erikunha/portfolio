import type { CSSProperties } from 'react';
import { ExternalLink } from '@/components/ExternalLink';
import { aboutContent } from '@/content/about';
import { responsibilities } from '@/content/responsibilities';
import type { AboutContent } from '@/content/schemas';
import { SCROLL_REGION_LABELS } from '@/content/section-labels';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { Panel } from '@/design-system';
import { codeTailStart } from '@/lib/keep-tail';
import { CompanyMention } from '../../CompanyLink';
import { RoleTyper } from '../../client/RoleTyper';
import { IconReadme } from '../../Icons';
import { KeepTail } from '../../KeepTail';

const FIRST_LINE_NUMBER = 1;
const CODE_SAMPLE_LOCALE = SITE_LOCALE.en;
const LINE_BREAK = '\n';
const INDENT_PROPERTY = '--ab-indent';

type CodeToken = AboutContent['code']['tokens'][number];

interface CodeSegment {
  key: string;
  text: string;
  className: string;
}

interface CodeLine {
  key: number;
  indent: number;
  head: CodeSegment[];
  tail: CodeSegment[];
  ends: boolean;
}

function splitSegments(
  segments: readonly CodeSegment[],
  offset: number,
): [CodeSegment[], CodeSegment[]] {
  const head: CodeSegment[] = [];
  const tail: CodeSegment[] = [];
  let position = 0;
  for (const segment of segments) {
    const end = position + segment.text.length;
    if (end <= offset) {
      head.push(segment);
    } else if (position >= offset) {
      tail.push(segment);
    } else {
      const cut = offset - position;
      head.push({ ...segment, key: `${segment.key}-head`, text: segment.text.slice(0, cut) });
      tail.push({ ...segment, key: `${segment.key}-tail`, text: segment.text.slice(cut) });
    }
    position = end;
  }
  return [head, tail];
}

function toCodeLines(tokens: readonly CodeToken[]): CodeLine[] {
  const lines: CodeSegment[][] = [[]];
  for (const token of tokens) {
    token.text.split(LINE_BREAK).forEach((piece, index) => {
      if (index > 0) lines.push([]);
      if (piece) {
        lines[lines.length - 1]?.push({
          key: `${token.id}-${index}`,
          text: piece,
          className: token.className,
        });
      }
    });
  }
  return lines.map((segments, key) => {
    const text = segments.map((segment) => segment.text).join('');
    const [head, tail] = splitSegments(segments, codeTailStart(text));
    return {
      key,
      indent: text.length - text.trimStart().length,
      head,
      tail,
      ends: key < lines.length - 1,
    };
  });
}

function CodeSegments({ segments }: { segments: readonly CodeSegment[] }) {
  return segments.map((segment) => (
    <span key={segment.key} className={segment.className}>
      {segment.text}
    </span>
  ));
}

export function About({ locale }: { locale: SiteLocale }) {
  const c = aboutContent[locale];
  const lineNumbers = Array.from(
    { length: c.whoami.gutterLines },
    (_, index) => index + FIRST_LINE_NUMBER,
  );
  return (
    <section id="sec-readme" tabIndex={-1} aria-labelledby="about-header" className="about-section">
      <header className="about-section-header">
        <h2 id="about-header">
          <span data-type-reveal suppressHydrationWarning>
            {c.title}
          </span>
          <IconReadme />
          <span className="about-section-command" aria-hidden="true">
            {c.command}
          </span>
        </h2>
      </header>
      <div className="module-body-content">
        <div className="about-grid">
          <div className="about-col">
            <Panel reveal title={c.whoami.title} marker={c.marker}>
              <div className="ab-body ab-text">
                <div className="ab-gutter" aria-hidden="true">
                  {lineNumbers.map((lineNumber) => (
                    <span key={lineNumber}>{lineNumber}</span>
                  ))}
                </div>
                <div className="ab-prose">
                  <p>
                    <KeepTail>{c.whoami.intro}</KeepTail>
                  </p>
                  <h4>{c.whoami.principlesTitle}</h4>
                  {c.whoami.principles.map((line, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list that never reorders; a text key would repeat the sentence in the flight payload
                    <p key={index}>
                      <KeepTail>{line}</KeepTail>
                    </p>
                  ))}
                  <h4>{c.whoami.statusTitle}</h4>
                  <p>
                    {c.whoami.statusPrefix}
                    <RoleTyper role={c.whoami.role} className="ab-role font-bold" />
                    <KeepTail>{c.whoami.statusSuffix}</KeepTail>
                  </p>
                  {c.whoami.details.map((line, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list that never reorders; a text key would repeat the sentence in the flight payload
                    <p key={index}>
                      <KeepTail>{line}</KeepTail>
                    </p>
                  ))}
                </div>
              </div>
            </Panel>
            <Panel reveal title={c.now.title} marker={c.marker} className="ab-now">
              <dl className="ab-body">
                {c.now.rows.map((row) => (
                  <div key={row.k}>
                    <dt>{row.k}</dt>
                    <dd>
                      {row.company ? (
                        <CompanyMention
                          text={row.v}
                          company={row.company.name}
                          href={row.company.url}
                          locale={locale}
                        />
                      ) : (
                        row.v
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </Panel>
            <Panel reveal title={c.responsibilities.title} marker={c.marker} className="ab-resp">
              <section
                className="ab-body overflow-x-auto"
                aria-label={SCROLL_REGION_LABELS[locale]['sec-responsibilities']}
                // biome-ignore lint/a11y/noNoninteractiveTabindex: allow keyboard scrolling of responsibilities
                tabIndex={0}
              >
                <p className="ab-cmd">{c.responsibilities.command}</p>
                <pre>
                  {responsibilities.map((row) => (
                    <span key={row.name}>
                      <span className="ab-permissions">{row.perms}</span>
                      <span className="ab-user">{row.user}</span>
                      <span className="ab-group">{row.group}</span>
                      <span data-file="true" data-highlight={row.highlight || undefined}>
                        {row.name}
                      </span>
                    </span>
                  ))}
                </pre>
              </section>
            </Panel>
          </div>
          <div className="about-col">
            <Panel reveal title={c.stack.title} marker={c.marker} className="ab-stack">
              <dl className="ab-body">
                {c.stack.groups.map((group) => (
                  <div key={group.label}>
                    <dt>{group.label}</dt>
                    <dd>
                      <ul>
                        {group.items.map((item, index) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list that never reorders; a text key would repeat the sentence in the flight payload
                          <li key={index}>{item}</li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                ))}
              </dl>
            </Panel>
            <Panel
              reveal
              title={c.code.title}
              marker={c.marker}
              className="ab-code"
              action={
                <ExternalLink className="repo-link" href={c.code.repoHref}>
                  {c.code.repoLabel} <span aria-hidden="true">{c.code.repoGlyph}</span>
                  <span className="sr-only"> {c.code.repoNewTabNote}</span>
                </ExternalLink>
              }
            >
              <section
                className="ab-code-scroll"
                aria-label={SCROLL_REGION_LABELS[locale]['sec-readme']}
                // biome-ignore lint/a11y/noNoninteractiveTabindex: the labelled code region is a deliberate tab stop so keyboard users can focus and select the sample
                tabIndex={0}
              >
                <pre
                  className="ab-body"
                  lang={locale === CODE_SAMPLE_LOCALE ? undefined : CODE_SAMPLE_LOCALE}
                >
                  {toCodeLines(c.code.tokens).map((line) => (
                    <span
                      key={line.key}
                      className="ab-line"
                      style={{ [INDENT_PROPERTY]: line.indent } as CSSProperties}
                    >
                      <CodeSegments segments={line.head} />
                      {line.tail.length > 0 ? (
                        <span className="ab-tail">
                          <CodeSegments segments={line.tail} />
                        </span>
                      ) : null}
                      {line.ends ? LINE_BREAK : null}
                    </span>
                  ))}
                </pre>
              </section>
            </Panel>
          </div>
        </div>
      </div>
    </section>
  );
}
