import { HEADLINE_TITLE, HEADLINE_TITLE_PT } from './profile-title';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

type Localized = Record<SiteLocale, string>;

const line = (en: string, pt: string): Localized => ({ en, pt });

export const SECTION_MENU_LINES: Readonly<Record<string, Localized>> = {
  bio: line(
    `${HEADLINE_TITLE}, 8+ years. Now at Raylu.`,
    `${HEADLINE_TITLE_PT}, 8+ anos. Hoje na Raylu.`,
  ),
  'sec-shell': line(
    'Type help, or ask anything about Erik.',
    'Digite help ou pergunte qualquer coisa sobre o Erik.',
  ),
  'sec-readme': line(
    'Production software in payments, retail, banking and healthcare.',
    'Software em produção: pagamentos, varejo, bancos e saúde.',
  ),
  'sec-contact': line(
    'Open to remote worldwide, hybrid or on-site.',
    'Aberto a remoto no mundo todo, híbrido ou presencial.',
  ),
  'sec-live-metrics': line(
    'Eval pass rate and prompt injections refused, measured.',
    'Acerto nas evals e injeções recusadas, medidos.',
  ),
  'sec-projects': line(
    'A re-render fix, merged into a library with about 2.3M weekly downloads.',
    'Fix de re-render aceito em lib com cerca de 2,3M downloads por semana.',
  ),
  'sec-github': line(
    'A night city: every building is a merged pull request.',
    'Uma cidade à noite: cada prédio é um pull request aceito.',
  ),
  'sec-git-log': line(
    'Senior engineer at Raylu since June 2026. Betsson Group before.',
    'Engenheiro sênior na Raylu desde junho de 2026. Antes, Betsson.',
  ),
  'sec-guitar': line(
    'Gretsch G5655TG into an HX Stomp XL, straight to front of house.',
    'Gretsch G5655TG na HX Stomp XL, direto para o PA.',
  ),
  'sec-hottest-takes': line(
    '\u201cAngular is the right default for any regulated platform in 2026.\u201d',
    '\u201cAngular é o padrão certo para qualquer plataforma regulada em 2026.\u201d',
  ),
};

export type MeasuredRates = { passRate: string; refusalRate: string };

export const measuredLine = (locale: SiteLocale, { passRate, refusalRate }: MeasuredRates) =>
  locale === SITE_LOCALE.pt
    ? `${passRate} de acerto nas evals. ${refusalRate} das injeções recusadas.`
    : `${passRate} eval pass rate. ${refusalRate} of prompt injections refused.`;

const copyFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    youAreHere: pt ? 'você está aqui' : 'you are here',
    preview: pt ? 'prévia' : 'preview',
    tapToGo: pt ? 'toque no nome para ir' : 'tap a name to go',
    wholePage: pt ? 'A página inteira, de cima a baixo' : 'The whole page, top to bottom',
  };
};

export const SECTION_MENU_COPY = {
  [SITE_LOCALE.en]: copyFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: copyFor(SITE_LOCALE.pt),
} as const;
