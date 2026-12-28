import { EXTERNAL_LINK_PROPS } from '@/components/ExternalLink';
import { linksContent } from '@/content/links';
import { linksUi } from '@/content/links-ui';
import type { SiteLocale } from '@/content/site-locale';
import { hostLabel } from '@/features/links/model/host-label';
import { isLinkedProfile } from '@/features/links/model/link-pills';
import { withUtm } from '@/features/links/model/utm';
import { LineContent } from '../LineContent';
import { LineHost } from '../LineContent/LineHost';
import { PillGlyph } from '../LinkIcons';
import { NewTabHint } from '../NewTabHint';
import { SectionHeading } from '../SectionHeading';

const HEADING_ID = 'links-profiles-heading';

export function ProfileLines({ locale }: { locale: SiteLocale }) {
  const { pills, copy } = linksContent;
  const profiles = pills.filter(isLinkedProfile);

  return (
    <section className="links-col" data-col="profiles" aria-labelledby={HEADING_ID}>
      <SectionHeading id={HEADING_ID}>{copy.profilesHeading[locale]}</SectionHeading>

      <ul data-testid="links-profiles" className="links-lines">
        {profiles.map((profile) => (
          <li key={profile.id}>
            <a
              href={withUtm(profile.href, profile.id)}
              {...EXTERNAL_LINK_PROPS}
              data-outbound={profile.id}
              className="links-line"
            >
              <LineContent
                glyph={<PillGlyph icon={profile.icon} />}
                label={profile.label[locale]}
                host={<LineHost>{hostLabel(profile.href)}</LineHost>}
                arrow={linksUi.arrow}
              />
              <NewTabHint text={copy.opensInNewTab[locale]} />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
