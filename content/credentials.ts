import { z } from 'zod';
import { communityEvent } from './community';
import { CareerCredentialsSchema, type Credential, CredentialSchema } from './schemas';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

export const credentials: Credential[] = z.array(CredentialSchema).parse([
  {
    label: 'ANGULAR_DEVELOPER',
    badge: 'CERTIFIED',
    evidence: 'certificates.dev · 2024',
  },
  {
    label: 'ENGLISH',
    badge: 'IELTS_GENERAL_TRAINING',
    evidence: 'English proficiency',
  },
  {
    label: 'INTL_DEGREE',
    badge: 'WES_VERIFIED',
    evidence: 'World Education Services · 2022',
  },
]);

const CREDENTIAL_PT: Record<string, Partial<Credential>> = {
  ANGULAR_DEVELOPER: { badge: 'CERTIFICADO' },
  ENGLISH: { evidence: 'proficiência em inglês' },
  INTL_DEGREE: { badge: 'VERIFICADO_PELA_WES' },
};

export const localizedCredentials: Record<SiteLocale, Credential[]> = {
  [SITE_LOCALE.en]: credentials,
  [SITE_LOCALE.pt]: credentials.map((entry) =>
    CredentialSchema.parse({ ...entry, ...CREDENTIAL_PT[entry.label] }),
  ),
};

export const SCHEMA_CREDENTIAL_CATEGORY = 'certification';

export const credentialSchemaOrg: Record<string, { name: string; issuer: string }> = {
  ANGULAR_DEVELOPER: { name: 'Angular Developer Certification', issuer: 'certificates.dev' },
  INTL_DEGREE: {
    name: 'Verified International Academic Qualifications',
    issuer: 'World Education Services (WES)',
  },
};

export const institutionAddress: Record<string, { locality: string; country: string }> = {
  CO_OP_DIPLOMA: { locality: 'Vancouver', country: 'CA' },
  BS_INFO_SYSTEMS: { locality: 'Campinas', country: 'BR' },
};

const careerCredentialsFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  const event = communityEvent[locale];
  return CareerCredentialsSchema.parse({
    prompt: '$',
    statusMarker: '>',
    certifications: {
      label: pt ? 'Certificações' : 'Certifications',
      command: "git tag --list 'cert/*'",
      prefix: 'cert/',
    },
    education: {
      label: pt ? 'Formação' : 'Education',
      command: "git tag --list 'edu/*'",
      prefix: 'edu/',
    },
    community: {
      label: pt ? 'Comunidade' : 'Community',
      command: "git tag --list 'community/*'",
      heading: `community/${event.name} · ${event.year} · ${event.role}`,
      bullets: event.bullets,
      status: `status: ${event.statusLine}`,
    },
  });
};

export const careerCredentials: Record<SiteLocale, ReturnType<typeof careerCredentialsFor>> = {
  [SITE_LOCALE.en]: careerCredentialsFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: careerCredentialsFor(SITE_LOCALE.pt),
};
