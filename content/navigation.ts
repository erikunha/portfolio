import { LINKS_PATH } from './links.constants';
import { TOPBAR_MOTION_LABEL } from './motion-toggle';
import {
  DOCK_HIRE_LABEL,
  HIRE_ACCESSIBLE_NAME,
  NAV_VOCABULARY,
  SUMMARY_SHORT_LABEL,
  TOPBAR_HIRE_LINK,
  TOPBAR_NAV,
  TOPBAR_READING_LINK,
  type TopbarNavLink,
} from './nav';
import { offlineNotice } from './offline';
import { READING_PATHS } from './reading-paths';
import {
  localizedSectionLabel,
  SECTION_ID,
  SECTION_REGISTRY,
  type SectionDock,
  type SectionId,
  sectionPath,
} from './section-registry';
import type { OfflineNotice } from './shell-states.schema';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale';
import { LINKEDIN_URL } from './social-urls';

export type DockKey = SectionDock | 'hire';

export type DockControl = {
  key: DockKey;
  label: string;
  sectionId?: SectionId;
  href?: string;
  accessibleName?: string;
  lang?: string;
};

export type SiteLink = {
  label: string;
  shortLabel?: string;
  href: string;
  external: boolean;
  accessibleName?: string;
};

export type NavigationCopy = {
  drawerLabel: string;
  navLabel: string;
  openMenu: string;
  closeDrawer: string;
  closeText: string;
  otherPagesLabel: string;
  youAreHere: string;
  dockLabel: string;
  motionLabel: string;
  motionOn: string;
  motionOff: string;
  langSwitchLabel: string;
  skipLabel: string;
  siteNavLabel: string;
  backToTopLabel: string;
};

export type Navigation = {
  copy: NavigationCopy;
  dock: readonly DockControl[];
  siteLinks: readonly SiteLink[];
};

const navigationCopyFor = (locale: SiteLocale): NavigationCopy => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    drawerLabel: pt ? 'Menu de seções' : 'Section menu',
    navLabel: pt ? 'Seções da página' : 'Page sections',
    openMenu: pt ? 'Abrir menu' : 'Open menu',
    closeDrawer: pt ? 'Fechar menu' : 'Close menu',
    closeText: pt ? 'Fechar' : 'Close',
    otherPagesLabel: pt ? 'Outras páginas' : 'Other pages',
    youAreHere: pt ? 'você está aqui' : 'you are here',
    dockLabel: pt ? 'principal' : 'primary',
    motionLabel: pt ? 'ANIMAÇÃO' : TOPBAR_MOTION_LABEL,
    motionOn: pt ? 'SIM' : 'ON',
    motionOff: pt ? 'NÃO' : 'OFF',
    langSwitchLabel: pt ? 'Idioma' : 'Language',
    skipLabel: pt ? 'Pular para o conteúdo' : 'Skip to main content',
    siteNavLabel: pt ? 'Navegação do site' : 'Site navigation',
    backToTopLabel: pt ? 'Voltar ao topo' : 'Back to top',
  };
};

const dockControlsFor = (locale: SiteLocale): Navigation['dock'] => {
  const pt = locale === SITE_LOCALE.pt;
  const homeLabel = localizedSectionLabel(locale, SECTION_ID.home).toUpperCase();
  return [
    { key: 'home', label: homeLabel, sectionId: SECTION_ID.home },
    { key: 'work', label: NAV_VOCABULARY[locale].work, sectionId: SECTION_ID.projects },
    {
      key: 'shell',
      label: 'SHELL',
      sectionId: SECTION_ID.shell,
      ...(pt ? { lang: SITE_LOCALE.en } : {}),
    },
    {
      key: 'hire',
      label: DOCK_HIRE_LABEL[locale],
      href: LINKEDIN_URL,
      accessibleName: HIRE_ACCESSIBLE_NAME[locale],
    },
    { key: 'menu', label: 'MENU' },
  ];
};

const siteLinksFor = (locale: SiteLocale): Navigation['siteLinks'] => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    {
      label: pt ? 'Ver CV' : 'View CV',
      href: localizedPath(locale, READING_PATHS.cv),
      external: false,
    },
    {
      label: `${NAV_VOCABULARY[locale].linkedin} \u2197`,
      href: LINKEDIN_URL,
      external: true,
      accessibleName: HIRE_ACCESSIBLE_NAME[locale],
    },
    {
      label: pt ? 'Resumo de 30 segundos' : '30-second summary',
      shortLabel: SUMMARY_SHORT_LABEL[locale],
      href: localizedPath(locale, READING_PATHS.summary),
      external: false,
    },
    { label: 'Links', href: LINKS_PATH[locale], external: false },
    { label: 'Design system', href: '/design-system', external: false },
  ];
};

const navigationFor = (locale: SiteLocale): Navigation => {
  return {
    copy: navigationCopyFor(locale),
    dock: dockControlsFor(locale),
    siteLinks: siteLinksFor(locale),
  };
};

export const NAVIGATION: Record<SiteLocale, Navigation> = {
  [SITE_LOCALE.en]: navigationFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: navigationFor(SITE_LOCALE.pt),
};

export type DrawerStop = {
  id: SectionId;
  label: string;
  href: string;
  prominent: boolean;
};

export type SiteNavChrome = {
  navigation: Navigation;
  stops: readonly DrawerStop[];
  topbarNav: readonly TopbarNavLink[];
  topbarReading: TopbarNavLink;
  topbarHire: TopbarNavLink & { accessibleName: string };
  sectionHrefs: Readonly<Record<string, string>>;
  dockKeyBySection: Readonly<Record<string, DockKey>>;
  offline: OfflineNotice;
};

type StopSource = {
  id: SectionId;
  label: Record<SiteLocale, string>;
  prominent?: boolean;
};

export function sectionStops(locale: SiteLocale, sections: readonly StopSource[]) {
  return sections.map((section) => ({
    id: section.id,
    label: section.label[locale],
    href: sectionPath(locale, section.id),
    prominent: section.prominent === true,
  }));
}

export function siteNavChrome(locale: SiteLocale): SiteNavChrome {
  const stops = sectionStops(locale, SECTION_REGISTRY);
  return {
    navigation: NAVIGATION[locale],
    stops,
    topbarNav: TOPBAR_NAV[locale],
    topbarReading: TOPBAR_READING_LINK[locale],
    topbarHire: TOPBAR_HIRE_LINK(locale),
    sectionHrefs: Object.fromEntries(stops.map(({ id, href }) => [id, href])),
    dockKeyBySection: Object.fromEntries(SECTION_REGISTRY.map(({ id, dock }) => [id, dock])),
    offline: offlineNotice[locale],
  };
}
