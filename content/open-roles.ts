import { SITE_LOCALE, type SiteLocale } from './site-locale';

export const OPEN_ROLES: Record<SiteLocale, readonly string[]> = {
  [SITE_LOCALE.en]: [
    'Senior',
    'Full-Stack Engineer',
    'AI Engineer',
    'Applied AI Engineer',
    'AI Product Engineer',
    'Founding Engineer',
  ],
  [SITE_LOCALE.pt]: [
    'Sênior',
    'Engenheiro Full-Stack',
    'Engenheiro de IA',
    'Engenheiro de IA Aplicada',
    'Engenheiro de Produto de IA',
    'Engenheiro Fundador',
  ],
};

export const OPEN_ROLE_TOKENS = [
  'senior',
  'full_stack_engineer',
  'ai_engineer',
  'applied_ai_engineer',
  'ai_product_engineer',
  'founding_engineer',
] as const;

const CONJUNCTION: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'and',
  [SITE_LOCALE.pt]: 'e',
};

const joinRoles = (roles: readonly string[], conjunction: string): string => {
  if (roles.length === 0) return '';
  if (roles.length === 1) return roles[0] as string;
  return `${roles.slice(0, -1).join(', ')} ${conjunction} ${roles[roles.length - 1] as string}`;
};

export const OPEN_ROLES_SENTENCE: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: joinRoles(OPEN_ROLES[SITE_LOCALE.en], CONJUNCTION[SITE_LOCALE.en]),
  [SITE_LOCALE.pt]: joinRoles(OPEN_ROLES[SITE_LOCALE.pt], CONJUNCTION[SITE_LOCALE.pt]),
};
