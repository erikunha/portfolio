import { linksContent } from '@/content/links';
import { linksUi } from '@/content/links-ui';
import type { SiteLocale } from '@/content/site-locale';
import { hostLabel } from '@/features/links/model/host-label';
import { isLinkedMail } from '@/features/links/model/link-pills';
import { CopyLinkButton } from '../client/CopyLinkButton.client';
import { LineContent } from '../LineContent';
import { LineHost } from '../LineContent/LineHost';
import { PillGlyph } from '../LinkIcons';
import { SectionHeading } from '../SectionHeading';

const HEADING_ID = 'links-contact-heading';

export function ContactLines({ locale, url }: { locale: SiteLocale; url: string }) {
  const { pills, copy } = linksContent;
  const mail = pills.filter(isLinkedMail);

  return (
    <section className="links-col" data-col="contact" aria-labelledby={HEADING_ID}>
      <SectionHeading id={HEADING_ID}>{copy.contactHeading[locale]}</SectionHeading>

      <ul data-testid="links-contact" className="links-lines">
        {mail.map((pill) => (
          <li key={pill.id}>
            <a href={pill.href} className="links-line">
              <LineContent
                glyph={<PillGlyph icon={pill.icon} />}
                label={pill.label[locale]}
                host={<LineHost>{copy.emailHint[locale]}</LineHost>}
                arrow={linksUi.arrow}
              />
            </a>
          </li>
        ))}
        <li>
          <CopyLinkButton
            url={url}
            host={<LineHost>{hostLabel(url)}</LineHost>}
            idleLabel={copy.copyLink[locale]}
            doneLabel={copy.copyDone[locale]}
            failedLabel={copy.copyFailed[locale]}
            failedMessage={copy.copyFailedMessage[locale]}
          />
        </li>
      </ul>
    </section>
  );
}
