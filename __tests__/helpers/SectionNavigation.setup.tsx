import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { SECTION_REGISTRY } from '@/content/section-registry';
import { LOCALE_HOME_PATH, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { SectionMenuBody, SectionMenuFoot } from '@/features/chrome/ui/SectionMenu/SectionMenuBody';
import {
  DRAWER_ID,
  MenuTrigger,
  SectionNavigation,
  SectionNavigationProvider,
  useSectionNavigation,
} from '@/features/chrome/ui/SectionNavigation';
import {
  type IntersectionObserverStub,
  installIntersectionObserver,
} from '@/tests/support/intersection-observer';
import { installMatchMedia, type MatchMediaStub } from '@/tests/support/match-media';

const fixture = {
  mockPathname: null as string | null,
  pathnameSuspended: false,
  reducedMotion: false,
  scrollIntoView: vi.fn(),
};

vi.mock('next/navigation', () => ({
  usePathname: () => {
    if (fixture.pathnameSuspended) throw new Promise(() => undefined);
    return fixture.mockPathname;
  },
}));

let observers: IntersectionObserverStub;

function report(...entries: Array<[Element | null, boolean]>) {
  act(() => {
    observers.latest().intersect(
      entries.map(([target, isIntersecting]) => {
        if (!target) throw new Error('Missing section target');
        return { target, isIntersecting };
      }),
    );
  });
}

function reveal(target: Element | null) {
  report([target, true]);
}

function leave(target: Element | null) {
  report([target, false]);
}

const MOTION_STORAGE_KEY = 'erik.motion';

const REDUCED_MOTION_QUERY = 'prefers-reduced-motion';
let media: MatchMediaStub;

function stubMatchMedia() {
  media = installMatchMedia(
    (query) => query.includes(REDUCED_MOTION_QUERY) && fixture.reducedMotion,
  );
}

function MenuBody() {
  return (
    <>
      <SectionMenuBody locale={LOCALE} />
      <SectionMenuFoot locale={LOCALE} />
    </>
  );
}

function Trigger() {
  const { openDrawer } = useSectionNavigation();
  return (
    <button
      type="button"
      data-testid="trigger"
      onClick={(event) => openDrawer(event.currentTarget)}
    >
      open
    </button>
  );
}

const LOCALE: SiteLocale = SITE_LOCALE.en;
const contextSnapshots: unknown[] = [];

function Probe() {
  contextSnapshots.push(useSectionNavigation());
  return null;
}

function Page({
  withHome = true,
  withMenuTrigger = false,
}: {
  withHome?: boolean;
  withMenuTrigger?: boolean;
}) {
  return (
    <SectionNavigationProvider
      chrome={siteNavChrome(LOCALE)}
      locale={LOCALE}
      route={LOCALE_HOME_PATH[LOCALE]}
    >
      {withMenuTrigger ? <MenuTrigger /> : null}
      <Trigger />
      <SectionNavigation body={<MenuBody />} />
      <main id="main-content" tabIndex={-1}>
        {SECTION_REGISTRY.filter(({ id }) => withHome || id !== 'bio').map(({ id }) => (
          <section key={id} id={id} tabIndex={-1} />
        ))}
        {withHome ? null : <section data-testid="hero-mobile" tabIndex={-1} />}
      </main>
    </SectionNavigationProvider>
  );
}

function MenuPage() {
  return (
    <SectionNavigationProvider
      chrome={siteNavChrome(LOCALE)}
      locale={LOCALE}
      route={LOCALE_HOME_PATH[LOCALE]}
    >
      <MenuTrigger />
      <SectionNavigation body={<MenuBody />} />
      <main id="main-content" tabIndex={-1}>
        {SECTION_REGISTRY.map(({ id }) => (
          <section key={id} id={id} tabIndex={-1} />
        ))}
      </main>
    </SectionNavigationProvider>
  );
}

function toggleState(toggle: HTMLElement): string {
  return toggle.querySelector('[data-motion-state]')?.textContent ?? '';
}

function panel() {
  return document.getElementById(DRAWER_ID) as HTMLElement;
}

function navLink(name: string) {
  return within(
    screen.getByRole('navigation', { name: NAVIGATION[LOCALE].copy.navLabel, hidden: true }),
  ).getByRole('link', { name, hidden: true });
}

export function setup() {
  beforeEach(() => {
    observers = installIntersectionObserver();
    fixture.reducedMotion = false;
    stubMatchMedia();
    fixture.scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView =
      fixture.scrollIntoView as unknown as typeof Element.prototype.scrollIntoView;
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    delete document.body.dataset.motion;
    localStorage.removeItem(MOTION_STORAGE_KEY);
  });

  afterEach(() => {
    for (const query of media.queries()) {
      expect(
        media.listenerCount(query),
        `${query}: the navigation must not listen to a media query, the drawer stays open across a viewport change`,
      ).toBe(0);
    }
    vi.unstubAllGlobals();
    fixture.mockPathname = null;
    fixture.pathnameSuspended = false;
  });

  return fixture;
}

export {
  contextSnapshots,
  LOCALE,
  leave,
  MenuPage,
  MOTION_STORAGE_KEY,
  navLink,
  observers,
  Page,
  Probe,
  panel,
  report,
  reveal,
  Trigger,
  toggleState,
};
