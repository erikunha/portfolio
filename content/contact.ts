import { contactCopy } from './contact-copy';
import { type ContactContent, ContactContentSchema } from './contact-types';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

export type { ContactContent, ContactFormCopy, TimezonePanelCopy } from './contact-types';
export { ContactContentSchema };

export const contactContent: Record<SiteLocale, ContactContent> = {
  [SITE_LOCALE.en]: ContactContentSchema.parse(contactCopy[SITE_LOCALE.en]),
  [SITE_LOCALE.pt]: ContactContentSchema.parse(contactCopy[SITE_LOCALE.pt]),
};
