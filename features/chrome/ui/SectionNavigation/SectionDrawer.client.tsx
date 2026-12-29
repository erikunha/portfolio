'use client';

import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { externalLinkProps } from '@/components/ExternalLink';
import { hrefLangOf } from '@/content/href-lang';
import { MOTION_STATE_SEPARATOR } from '@/content/motion-toggle';
import type { SectionId } from '@/content/section-registry';
import { LOCALE_HOME_PATH } from '@/content/site-locale';
import { NavItem } from '@/design-system';
import type { Follower } from '@/features/chrome/ui/SectionMenu/follow';
import { joinClassNames } from '@/lib/class-names/join-class-names';
import { SCROLL_LOCK_ATTRIBUTE } from '@/lib/dom/events';
import { LanguageSwitch } from './LanguageSwitch.client';
import { CURRENT_STOP_SELECTOR, DRAWER_ID, RELOAD_MARK } from './navigationIds';
import {
  useCurrentSection,
  useDrawerOpen,
  useMotionOn,
  useMotionState,
  useSectionNavigation,
} from './SectionNavigationProvider.client';

const TRAPPED_CONTROLS = 'a[href]:not([tabindex="-1"]), button';
const EXITING_ATTRIBUTE = 'data-exiting';
const SECTION_LINK = 'a[data-sec]';
const PAGE_LINKS = '.wm-links a';
const NATIVE_OPEN_SELECTOR = ':popover-open';

function markCurrentPage(panel: HTMLElement) {
  for (const link of panel.querySelectorAll<HTMLAnchorElement>(PAGE_LINKS)) {
    if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function useNativeOpenTakeover(
  panelRef: RefObject<HTMLDialogElement | null>,
  openDrawer: (trigger: HTMLElement | null) => void,
) {
  useEffect(() => {
    const panel = panelRef.current;
    if (typeof panel?.hidePopover !== 'function' || !panel.matches(NATIVE_OPEN_SELECTOR)) return;
    panel.hidePopover();
    openDrawer(null);
  }, [panelRef, openDrawer]);
}

type ModalPanel = {
  panelRef: RefObject<HTMLDialogElement | null>;
  closeRef: RefObject<HTMLButtonElement | null>;
  drawerOpen: boolean;
  settleDrawer: () => void;
  viewSource: string;
};

function useModalPanel({ panelRef, closeRef, drawerOpen, settleDrawer, viewSource }: ModalPanel) {
  const settleExitRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (!drawerOpen || !panel) return;
    settleExitRef.current?.();
    markCurrentPage(panel);
    const root = document.documentElement;
    root.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    try {
      panel.showModal();
    } catch (error) {
      root.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
      throw error;
    }
    const current = panel.querySelector<HTMLElement>(CURRENT_STOP_SELECTOR);
    (current ?? closeRef.current)?.focus();
    let follower: Follower | undefined;
    let closed = false;
    import('@/features/chrome/ui/SectionMenu/follow')
      .then(({ follow }) => follow(panel, viewSource, () => closed))
      .then((followed) => {
        if (closed) followed.stop();
        else follower = followed;
      }, reportError);
    return () => {
      closed = true;
      root.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
      follower?.stop();
      panel.setAttribute(EXITING_ATTRIBUTE, '');
      panel.inert = true;
      panel.close();
      settleDrawer();
      const done = () => {
        if (settleExitRef.current !== done) return;
        settleExitRef.current = null;
        panel.removeAttribute(EXITING_ATTRIBUTE);
        panel.inert = false;
      };
      settleExitRef.current = done;
      const fading = panel.getAnimations?.() ?? [];
      if (fading.length === 0) done();
      else Promise.all(fading.map(({ finished }) => finished)).then(done, done);
    };
  }, [panelRef, closeRef, drawerOpen, settleDrawer, viewSource]);

  useEffect(() => () => settleExitRef.current?.(), []);
}

function wrapTabFocus(event: KeyboardEvent, panel: HTMLDialogElement) {
  const controls = panel.querySelectorAll<HTMLElement>(TRAPPED_CONTROLS);
  const first = controls[0];
  const last = controls[controls.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && active === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first?.focus();
  }
}

function useFocusTrap(panelRef: RefObject<HTMLDialogElement | null>, drawerOpen: boolean) {
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel || event.key !== 'Tab') return;
      wrapTabFocus(event, panel);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [panelRef, drawerOpen]);
}

function DrawerMotionControl() {
  const { toggleMotion, copy } = useSectionNavigation();
  const motionOn = useMotionOn();
  const motionState = useMotionState();
  return (
    <button
      type="button"
      className="menu-motion"
      data-motion-toggle=""
      aria-pressed={motionOn}
      onClick={toggleMotion}
    >
      <span>{copy.motionLabel}</span>
      <span aria-hidden="true">
        {MOTION_STATE_SEPARATOR}
        <span data-motion-state="">{motionState}</span>
      </span>
    </button>
  );
}

const subscribeNothing = () => () => undefined;

function MenuNames() {
  const { chrome, copy, route, locale } = useSectionNavigation();
  const currentId = useCurrentSection();
  const hydrated = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  const onSectionsPage = useSyncExternalStore(
    subscribeNothing,
    () => route === LOCALE_HOME_PATH[locale],
    () => false,
  );
  return (
    <nav id="section-nav" className="wm-names" aria-label={copy.navLabel}>
      <ul>
        {chrome.stops.map(({ id, label, href, prominent }, index) => (
          <li key={id}>
            <NavItem
              className="wm-item"
              href={hydrated ? href : href.replace('#', `?${RELOAD_MARK}=${id}#`)}
              current={onSectionsPage && id === currentId}
              data-sec={id}
              data-on={index === 0 ? '' : undefined}
              data-prominent={prominent ? '' : undefined}
              label={
                <>
                  <span className="wm-label">{label}</span>
                  <span className="wm-you" aria-hidden="true">
                    {copy.youAreHere}
                  </span>
                </>
              }
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

function MenuLinks() {
  const { chrome, copy, locale } = useSectionNavigation();
  return (
    <nav className="wm-links" aria-label={copy.otherPagesLabel}>
      {chrome.navigation.siteLinks.map(({ label, shortLabel, href, external, accessibleName }) => (
        <a
          key={href}
          href={href}
          hrefLang={hrefLangOf(locale, href)}
          aria-label={accessibleName}
          {...externalLinkProps(external)}
        >
          <span className={shortLabel && 'wm-long'}>{label}</span>
          <span className="wm-short">{shortLabel}</span>
        </a>
      ))}
    </nav>
  );
}

export function SectionNavigation({ extra }: { extra?: ReactNode }) {
  const { store, openDrawer, closeDrawer, settleDrawer, jump, copy, locale } =
    useSectionNavigation();
  const drawerOpen = useDrawerOpen();
  const panelRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useNativeOpenTakeover(panelRef, openDrawer);
  useModalPanel({
    panelRef,
    closeRef,
    drawerOpen,
    settleDrawer,
    viewSource: `/menu-view/${locale}`,
  });
  useFocusTrap(panelRef, drawerOpen);

  const onCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    closeDrawer(true);
  };

  const onClose = (event: SyntheticEvent<HTMLDialogElement>) => {
    if (!event.currentTarget.open && store.get().drawerOpen) closeDrawer(true);
  };

  const onPanelClick = (event: MouseEvent<HTMLDialogElement>) => {
    const link = (event.target as Element).closest<HTMLElement>(SECTION_LINK);
    if (link?.dataset.sec) jump(event, link.dataset.sec as SectionId);
  };

  return (
    <div className="section-nav-root">
      <dialog
        ref={panelRef}
        id={DRAWER_ID}
        popover="auto"
        className={joinClassNames('section-menu', drawerOpen && 'is-open')}
        aria-label={copy.drawerLabel}
        onCancel={onCancel}
        onClose={onClose}
        onClick={onPanelClick}
      >
        <div className="wm">
          <div className="wm-top">
            <button
              ref={closeRef}
              type="button"
              className="menu-close"
              aria-label={copy.closeDrawer}
              popoverTarget={DRAWER_ID}
              popoverTargetAction="hide"
              onClick={() => closeDrawer(true)}
            >
              {copy.closeText}
            </button>
            <DrawerMotionControl />
            <LanguageSwitch className="menu-lang" />
          </div>
          <div className="wm-slot" />
          <MenuNames />
          <MenuLinks />
          {extra ? <div className="menu-extra">{extra}</div> : null}
        </div>
      </dialog>
    </div>
  );
}
