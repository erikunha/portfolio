import { SHELL_PROMPT, SHELL_USER } from './brand';
import { FooterContentSchema } from './footer.schema';
import { MAIN_CONTENT_ID } from './landmarks';
import { LINKS_PATH } from './links.constants';
import { NAV_VOCABULARY } from './nav';
import { localizedSectionLabel, SECTION_ID, type SectionId } from './section-registry';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';
import { EXTERNAL_LINK_GLYPH } from './terminal-chrome';

const HOME_HREF = `#${MAIN_CONTENT_ID}`;
const SECTION_HREF_PREFIX = '#';
const BUILD_YEAR = new Date().getFullYear();

const sectionLink = (locale: SiteLocale, id: SectionId, href = `${SECTION_HREF_PREFIX}${id}`) => ({
  label: localizedSectionLabel(locale, id),
  href,
});

const sessionLabelsFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    user: pt ? 'usuário' : 'user',
    uptime: pt ? 'tempo de sessão' : 'uptime',
    depth: pt ? 'profundidade do scroll' : 'scroll depth',
    seen: pt ? 'seções vistas' : 'sections seen',
    commands: pt ? 'comandos executados' : 'commands run',
  };
};

const footerConnections = () => {
  return [
    {
      protocol: 'tcp',
      state: 'ESTABLISHED',
      href: social.github,
      label: social.githubLabel,
      external: true,
    },
    {
      protocol: 'tcp',
      state: 'LISTEN',
      href: social.linkedin,
      label: social.linkedinLabel,
      external: true,
    },
    {
      protocol: 'tcp',
      state: 'ESTABLISHED',
      href: social.site,
      label: social.siteLabel,
      external: true,
    },
    {
      protocol: 'tcp',
      state: 'ESTABLISHED',
      href: '/design-system',
      label: '~/design_system',
      external: false,
    },
  ];
};

const siteMapGroupsFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    {
      directory: './whoami/',
      links: [
        sectionLink(locale, SECTION_ID.home, HOME_HREF),
        sectionLink(locale, SECTION_ID.about),
      ],
    },
    {
      directory: './work/',
      links: [
        sectionLink(locale, SECTION_ID.projects),
        sectionLink(locale, SECTION_ID.github),
        sectionLink(locale, SECTION_ID.career),
      ],
    },
    {
      directory: './measured/',
      links: [sectionLink(locale, SECTION_ID.shell), sectionLink(locale, SECTION_ID.measured)],
    },
    {
      directory: './off_hours/',
      links: [sectionLink(locale, SECTION_ID.guitar), sectionLink(locale, SECTION_ID.opinions)],
    },
    {
      directory: './contact/',
      links: [sectionLink(locale, SECTION_ID.contact)],
    },
    {
      directory: './pages/',
      links: [
        { label: NAV_VOCABULARY[locale].summary, href: localizedPath(locale, '/summary') },
        { label: 'DESIGN_SYSTEM', href: '/design-system' },
        { label: pt ? 'LINK_NA_BIO' : 'LINK_IN_BIO', href: LINKS_PATH[locale] },
        { label: pt ? 'VER_CV' : 'VIEW_CV', href: localizedPath(locale, '/cv') },
        { label: pt ? 'PRIVACIDADE' : 'PRIVACY', href: localizedPath(locale, '/privacy') },
      ],
    },
  ];
};

const rebootCopyFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    label: pt ? 'pressione R para reiniciar, voltar ao topo' : 'press R to reboot, back to top',
    before: pt ? 'pressione' : 'press',
    key: 'R',
    after: pt ? 'para reiniciar' : 'to reboot',
    touch: pt ? 'reiniciar, voltar ao topo' : 'reboot, back to top',
    announcement: pt
      ? 'Sessão reiniciada. De volta ao topo; sua sessão está preservada.'
      : 'Session rebooted. Back at the top; your session is preserved.',
  };
};

const footerContentFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return FooterContentSchema.parse({
    shutdownTitle: pt ? '[DESLIGAMENTO DO SISTEMA INICIADO]' : '[SYSTEM SHUTDOWN INITIATED]',
    prompt: SHELL_PROMPT,
    shutdownCommand: 'shutdown -h now',
    sessionTitle: pt ? 'RELATÓRIO_DE_SESSÃO' : 'SESSION_REPORT',
    sessionLabels: sessionLabelsFor(locale),
    user: SHELL_USER,
    netstatTitle: 'NETSTAT -AN',
    externalGlyph: EXTERNAL_LINK_GLYPH,
    connectionLabels: {
      protocol: 'Proto',
      state: pt ? 'Estado' : 'State',
      endpoint: pt ? 'Destino' : 'Endpoint',
    },
    connections: footerConnections(),
    treeTitle: 'LS -R ~/',
    treeOpenDirectory: './work/',
    treeLabel: pt ? 'Mapa do site' : 'Site map',
    fileCount: { one: pt ? 'arquivo' : 'file', other: pt ? 'arquivos' : 'files' },
    groups: siteMapGroupsFor(locale),
    halted: pt ? '[SISTEMA ENCERRADO]' : '[SYSTEM HALTED]',
    haltedAt: pt ? 'ENCERRADO ÀS' : 'HALTED AT',
    reboot: rebootCopyFor(locale),
    receipt: {
      label: pt ? 'última requisição registrada' : 'last request recorded',
    },
    copyright: pt
      ? `© ${BUILD_YEAR} erik cunha · esta sessão termina aqui · o trabalho não.`
      : `© ${BUILD_YEAR} erik cunha · this session ends here · the work doesn't.`,
  });
};

export const footerContent: Record<SiteLocale, ReturnType<typeof footerContentFor>> = {
  [SITE_LOCALE.en]: footerContentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: footerContentFor(SITE_LOCALE.pt),
};

export const footerSectionIds = footerContent[SITE_LOCALE.en].groups.flatMap((group) =>
  group.links
    .filter((link) => link.href.startsWith(SECTION_HREF_PREFIX))
    .map((link) =>
      link.href === HOME_HREF ? SECTION_ID.home : link.href.slice(SECTION_HREF_PREFIX.length),
    ),
);
