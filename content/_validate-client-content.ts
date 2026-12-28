import { z } from 'zod';
import { brandByLocale } from './brand';
import { ContactContentSchema } from './contact';
import { contactCopy } from './contact-copy';
import { copyFeedback } from './copy-button';
import { localizedDmesgLines } from './dmesg';
import { errorsContent } from './errors';
import { ErrorsContentSchema } from './errors.schema';
import { CopyFeedbackSchema } from './footer.schema';
import { heroClientContent } from './hero-client';
import { NAVIGATION } from './navigation';
import { createNavigationSchema } from './navigation.schema';
import {
  BrandSchema,
  DmesgLineSchema,
  HeroClientContentSchema,
  SectionRegistrySchema,
} from './schemas';
import { SECTION_REGISTRY } from './section-registry';
import { shellResponses } from './shell-commands';
import { shellUi } from './shell-ui';
import { ShellCommandsSchema, ShellUiSchema, TerminalChromeSchema } from './shell-ui.schema';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { EMAIL_ADDRESS, LINKEDIN_URL } from './social-urls';
import { contactChrome, shellChrome } from './terminal-chrome';
import { worldMap } from './world-map';
import { WorldMapSchema } from './world-map.schema';

const LOCALES = Object.values(SITE_LOCALE) as SiteLocale[];

for (const lines of Object.values(localizedDmesgLines)) z.array(DmesgLineSchema).parse(lines);
for (const responses of Object.values(shellResponses)) ShellCommandsSchema.parse(responses);
for (const locale of LOCALES) {
  ShellUiSchema.parse(shellUi[locale]);
  TerminalChromeSchema.parse(shellChrome[locale]);
  TerminalChromeSchema.parse(contactChrome[locale]);
  createNavigationSchema(SECTION_REGISTRY.map(({ id }) => id)).parse(NAVIGATION[locale]);
  ContactContentSchema.parse(contactCopy[locale]);
  ErrorsContentSchema.parse(errorsContent[locale]);
  BrandSchema.parse(brandByLocale[locale]);
  HeroClientContentSchema.parse(heroClientContent[locale]);
  CopyFeedbackSchema.parse(copyFeedback[locale]);
}
SectionRegistrySchema.parse(SECTION_REGISTRY);
z.object({ email: z.email(), linkedin: z.url() }).parse({
  email: EMAIL_ADDRESS,
  linkedin: LINKEDIN_URL,
});
WorldMapSchema.parse(worldMap);
