import { BREAK_AFTER, BreakAfter } from '@/components/BreakAfter';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ExternalLink } from '@/components/ExternalLink';
import { IconContact } from '@/components/Icons';
import { Module } from '@/components/Module';
import { contactContent } from '@/content/contact';
import { timezonePlaceholderRows } from '@/content/contact-rules';
import { copyFeedback } from '@/content/copy-button';
import { profilePresentation } from '@/content/profile';
import { SECTION_LABELS } from '@/content/section-labels';
import type { SiteLocale } from '@/content/site-locale';
import { social } from '@/content/social';
import { contactChrome, EXTERNAL_LINK_GLYPH } from '@/content/terminal-chrome';
import { ERIK_PIN } from '@/content/world-map';
import { Panel } from '@/design-system';
import { ContactFormLazy } from '@/features/contact/ui/ContactForm';
import { ContactCopyButton } from '@/features/contact/ui/ContactForm/ContactCopyButton.client';
import { ContactIslandProvider } from '@/features/contact/ui/ContactIsland/ContactIslandProvider.client';
import { ContactPrivacyNotice } from '@/features/contact/ui/ContactPrivacyNotice';
import { ContactTimezoneLazy, ContactTimezoneStatic } from '@/features/contact/ui/ContactTimezone';

function EmailChannel({ locale }: { locale: SiteLocale }) {
  const { section, channels } = contactContent[locale];
  return (
    <div className="contact-channel-row">
      <dt>{channels.emailLabel}</dt>
      <dd>
        <a className="contact-channel-email" href={`mailto:${section.email}`}>
          <BreakAfter chars={BREAK_AFTER.email}>{section.email}</BreakAfter>
        </a>
        <ContactCopyButton
          value={section.email}
          labels={{ copy: section.copyEmail, copied: section.copyEmailCopied }}
          feedback={copyFeedback[locale]}
        />
      </dd>
    </div>
  );
}

function ProfileChannels({ locale }: { locale: SiteLocale }) {
  const { section, channels } = contactContent[locale];
  return (
    <>
      <div className="contact-channel-row">
        <dt>{channels.linkedinLabel}</dt>
        <dd>
          <ExternalLink
            className="btn contact-channel-cta"
            data-variant="primary"
            href={section.linkedinHref}
          >
            {channels.linkedinCta} <span aria-hidden="true">{channels.linkedinGlyph}</span>
            <span className="sr-only"> {channels.linkedinNewTabNote}</span>
          </ExternalLink>
        </dd>
      </div>
      <div className="contact-channel-row">
        <dt>{channels.githubLabel}</dt>
        <dd>
          <ExternalLink
            className="contact-channel-link"
            href={social.github}
            aria-label={channels.githubAccessibleLabel}
          >
            {social.githubLabel}
            <span className="contact-channel-glyph" aria-hidden="true">
              {EXTERNAL_LINK_GLYPH}
            </span>
          </ExternalLink>
        </dd>
      </div>
    </>
  );
}

function ChannelsPanel({ locale }: { locale: SiteLocale }) {
  const { channels } = contactContent[locale];
  return (
    <Panel
      as="section"
      className="contact-channels"
      title={channels.title}
      marker={channels.marker}
      titleId="contact-channels-title"
    >
      <div className="ab-body">
        <dl className="contact-channels-body">
          <EmailChannel locale={locale} />
          <ProfileChannels locale={locale} />
        </dl>
      </div>
    </Panel>
  );
}

function ContactFacts({ locale }: { locale: SiteLocale }) {
  const { channels, timezone } = contactContent[locale];
  const presentation = profilePresentation[locale];
  const { facts } = timezone;
  const factRows: ReadonlyArray<readonly [string, string]> = [
    [facts.availabilityLabel, presentation.availability],
    [facts.modeLabel, facts.modeValue],
    [facts.engagementLabel, facts.engagementValue],
    [facts.replyLabel, facts.replyValue],
    [channels.languagesLabel, presentation.languagesLine],
  ];
  return (
    <dl className="contact-facts">
      {factRows.map(([label, value]) => (
        <div className="contact-fact" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ContactSection({ locale, defer }: { locale: SiteLocale; defer?: boolean }) {
  const { section, timezone } = contactContent[locale];
  return (
    <Module
      id="sec-contact"
      header={section.command}
      mobileHeader={section.mobileCommand}
      name={SECTION_LABELS[locale]['sec-contact']}
      icon={<IconContact />}
      defer={defer}
      variant="green"
    >
      <ContactIslandProvider>
        <div className="contact-layout">
          <div className="contact-main">
            <ErrorBoundary locale={locale}>
              <ContactFormLazy
                copy={contactContent[locale]}
                chrome={contactChrome[locale]}
                loadingLabel={contactContent[locale].section.loadingLabel}
                privacyNotice={
                  <ContactPrivacyNotice notice={contactContent[locale].form.privacy} />
                }
              />
            </ErrorBoundary>
            <noscript>
              <p className="contact-nojs" data-testid="contact-nojs">
                {section.noscript}{' '}
                <a href={`mailto:${section.email}`}>
                  <BreakAfter chars={BREAK_AFTER.email}>{section.email}</BreakAfter>
                </a>
              </p>
            </noscript>
            <div className="contact-reach">
              <ChannelsPanel locale={locale} />
              <ContactFacts locale={locale} />
            </div>
          </div>
          <Panel
            as="section"
            className="contact-timezone"
            title={timezone.title}
            marker={timezone.marker}
            titleId="contact-timezone-title"
            data-locale={locale}
          >
            <div className="ab-body">
              <ContactTimezoneLazy copy={timezone}>
                <ContactTimezoneStatic
                  loadingLabel={timezone.loading}
                  placeholderRows={timezonePlaceholderRows(timezone.map, ERIK_PIN.code)}
                />
              </ContactTimezoneLazy>
            </div>
          </Panel>
        </div>
      </ContactIslandProvider>
    </Module>
  );
}
