import { contactCopy } from '@/content/contact-copy';
import type { SiteLocale } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { ContactPrivacyNotice } from '@/features/contact/ui/ContactPrivacyNotice';

export function contactFormProps(locale: SiteLocale) {
  const copy = contactCopy[locale];
  return {
    copy,
    chrome: contactChrome[locale],
    privacyNotice: <ContactPrivacyNotice notice={copy.form.privacy} />,
  };
}
