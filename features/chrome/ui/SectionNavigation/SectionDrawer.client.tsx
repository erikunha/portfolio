'use client';

import {
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { externalLinkProps } from '@/components/ExternalLink';
import { MOTION_STATE_SEPARATOR, TOPBAR_MOTION_LABEL } from '@/content/nav';
import type { SectionId } from '@/content/section-registry';
import { LOCALE_HOME_PATH } from '@/content/site-locale';
import { NavItem } from '@/design-system';
import type { Follower } from '@/features/chrome/ui/SectionMenu/follow';
import { joinClassNames } from '@/lib/class-names/join-class-names';
import { LanguageSwitch } from './LanguageSwitch.client';
import { CURRENT_STOP_SELECTOR, DRAWER_ID } from './navigationIds';
import {
  useCurrentSection,
  useDrawerOpen,
  useMotionOn,
  useMotionState,
  useSectionNavigation,
} from './SectionNavigationProvider.client';

const TRAPPED_CONTROLS = 'a[href]:not([tabindex="-1"]), button';
const SCROLL_LOCK_ATTRIBUTE = 'data-scroll-locked';
const EXITING_ATTRIBUTE = 'data-exiting';
const SECTION_LINK = 'a[data-sec]';
const PAGE_LINKS = '.wm-hire a, .wm-others a';
const NATIVE_OPEN_SELECTOR = ':popover-open';
const NAME_COLUMNS = 2;
const EXTERNAL_GLYPH = '\u2197';
const CLOSE_PATH = 'M2 2l10 10M12 2L2 12';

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
    panel.showModal();
    document.documentElement.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    const current = panel.querySelector<HTMLElement>(CURRENT_STOP_SELECTOR);
    (current ?? closeRef.current)?.focus();
    let follower: Follower | undefined;
    let closed = false;
    import('@/features/chrome/ui/SectionMenu/follow').then(async ({ fill, follow }) => {
      await fill(panel, viewSource);
      if (!closed) follower = follow(panel);
    }, reportError);
    return () => {
      closed = true;
      document.documentElement.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
      const leaving = follower?.leave();
      follower?.stop();
      panel.close();
      if (!leaving) {
        settleDrawer();
        return;
      }
      panel.setAttribute(EXITING_ATTRIBUTE, '');
      panel.inert = true;
      panel.show();
      settleDrawer();
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        settleExitRef.current = null;
        panel.removeAttribute(EXITING_ATTRIBUTE);
        panel.inert = false;
        panel.close();
      };
      settleExitRef.current = done;
      leaving.then(done, done);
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
  const { toggleMotion } = useSectionNavigation();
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
      <span>{TOPBAR_MOTION_LABEL}</span>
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
  const onSectionsPage = useSyncExternalStore(
    subscribeNothing,
    () => route === LOCALE_HOME_PATH[locale],
    () => false,
  );
  const rows = { '--rows': Math.ceil(chrome.stops.length / NAME_COLUMNS) } as CSSProperties;
  return (
    <nav id="section-nav" className="wm-names" aria-label={copy.navLabel}>
      <ul style={rows}>
        {chrome.stops.map(({ id, label, href, prominent }, index) => (
          <li key={id}>
            <NavItem
              className="wm-item"
              href={href}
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
  const { chrome, copy } = useSectionNavigation();
  const [cv, ...rest] = chrome.navigation.siteLinks;
  const hire = rest.find(({ external }) => external);
  return (
    <>
      <div className="wm-hire">
        <a className="wm-act wm-cv" href={cv?.href}>
          {cv?.label}
        </a>
        <a
          className="wm-act wm-linkedin"
          href={hire?.href}
          aria-label={hire?.accessibleName}
          {...externalLinkProps(true)}
        >
          {hire?.label} <span aria-hidden="true">{EXTERNAL_GLYPH}</span>
        </a>
      </div>
      <nav className="wm-others" aria-label={copy.otherPagesLabel}>
        {rest
          .filter(({ external }) => !external)
          .map(({ label, href }) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
      </nav>
    </>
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
    else if (event.target === event.currentTarget) closeDrawer(true);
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
              <svg viewBox="0 0 14 14" aria-hidden="true" focusable="false">
                <path d={CLOSE_PATH} />
              </svg>
              {copy.closeText}
            </button>
            <DrawerMotionControl />
            <LanguageSwitch className="menu-lang" />
          </div>
          <MenuNames />
          <div className="wm-view" aria-hidden="true" />
          <p className="wm-line" />
          <div className="wm-strip" aria-hidden="true" />
          <MenuLinks />
          {extra ? <div className="menu-extra">{extra}</div> : null}
        </div>
      </dialog>
    </div>
  );
}
