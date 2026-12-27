import { useId } from 'react';
import { ExternalLink } from '@/components/ExternalLink';
import { communityEvent } from '@/content/community';
import { careerCredentials, localizedCredentials } from '@/content/credentials';
import { educationTags } from '@/content/education';
import type { Credential } from '@/content/schemas';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { CommandText } from '@/features/home/career/ui/CommandText';

const asWritten = (
  text: string,
  english: readonly Credential[],
  field: 'badge' | 'evidence',
): 'no' | undefined => (english.some((entry) => entry[field] === text) ? 'no' : undefined);

export function CredentialsSection({
  locale,
  id,
  communityId,
}: {
  locale: SiteLocale;
  id?: string;
  communityId?: string;
}) {
  const groupId = useId();
  const event = communityEvent[locale];
  const { link: eventLink } = event;
  const { certifications, education, community, prompt, statusMarker } = careerCredentials[locale];
  const groups = [
    {
      ...certifications,
      entries: localizedCredentials[locale],
      english: localizedCredentials[SITE_LOCALE.en],
    },
    { ...education, entries: educationTags(locale), english: educationTags(SITE_LOCALE.en) },
  ];
  return (
    <div id={id} className="career-tags">
      {groups.map((group) => (
        // biome-ignore lint/a11y/useSemanticElements: these are career facts, not form controls
        <div key={group.prefix} role="group" aria-labelledby={`${groupId}-${group.prefix}`}>
          <h3 id={`${groupId}-${group.prefix}`} className="career-command">
            <span className="sr-only">{group.label}</span>
            <span aria-hidden="true" data-type-reveal suppressHydrationWarning>
              <span>{prompt}</span> <CommandText>{group.command}</CommandText>
            </span>
          </h3>
          <ul className="career-tag-list">
            {group.entries.map((entry) => (
              <li key={entry.label}>
                <span className="career-tag-key" translate="no" lang="en">
                  {group.prefix}
                  {entry.label}
                </span>
                <span translate={asWritten(entry.badge, group.english, 'badge')}>
                  {entry.badge}
                </span>
                <span translate={asWritten(entry.evidence, group.english, 'evidence')}>
                  {entry.evidence}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {/* biome-ignore lint/a11y/useSemanticElements: these are career facts, not form controls */}
      <div id={communityId} role="group" aria-labelledby={`${groupId}-community`}>
        <h3 id={`${groupId}-community`} className="career-command">
          <span className="sr-only">{community.label}</span>
          <span aria-hidden="true" data-type-reveal suppressHydrationWarning>
            <span>{prompt}</span> <CommandText>{community.command}</CommandText>
          </span>
        </h3>
        <div className="career-community">
          <p className="career-tag-key">
            <ExternalLink href={eventLink.href}>
              <span>{community.heading}</span>
              <span className="sr-only"> {event.newTabLabel}</span>
            </ExternalLink>
          </p>
          <ul>
            {community.bullets.map((bullet, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list that never reorders; a text key would repeat the sentence in the flight payload
              <li key={index}>{bullet}</li>
            ))}
          </ul>
          <p className="career-community-status">
            <span aria-hidden="true">{statusMarker}</span> {community.status}
          </p>
        </div>
      </div>
    </div>
  );
}
