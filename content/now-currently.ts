import {
  HEADLINE_TITLE,
  HEADLINE_TITLE_PT,
  PROFILE_TITLE,
  PROFILE_TITLE_PT,
} from './profile-title';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

export const whoisTitle: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: HEADLINE_TITLE,
  [SITE_LOCALE.pt]: HEADLINE_TITLE_PT,
};

export const nowCurrently: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: `${PROFILE_TITLE}. Brazil · UTC-3 · open to relocation · any timezone overlap. Raylu: Fastify and PostgreSQL to Next.js, AI deal origination · private markets.`,
  [SITE_LOCALE.pt]: `${PROFILE_TITLE_PT}. Brasil · UTC-3 · aberto a relocação · qualquer sobreposição de fuso. Raylu: do Fastify e PostgreSQL ao Next.js, originação de negócios com IA · mercados privados.`,
};

export const NOW_CURRENTLY = nowCurrently[SITE_LOCALE.en];

export const WHOIS_TITLE = whoisTitle[SITE_LOCALE.en];
