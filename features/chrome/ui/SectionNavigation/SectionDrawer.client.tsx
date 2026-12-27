'use client';

import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { MOTION_STATE_SEPARATOR, TOPBAR_MOTION_LABEL } from '@/content/nav';
import { SECTION_MENU_COPY } from '@/content/section-menu';
import type { SectionId } from '@/content/section-registry';
import { LOCALE_HOME_PATH } from '@/content/site-locale';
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
const CURRENT_LINK = '.wm-item';
const SECTION_LINK = 'a[data-sec]';
const PAGE_LINKS = '.wm-hire a, .wm-others a';
const NATIVE_OPEN_SELECTOR = ':popover-open';
const CLOSE_PATH = 'M2 2l10 10M12 2L2 12';

function markCurrent(panel: HTMLElement, currentId: string | null) {
  for (const link of panel.querySelectorAll<HTMLElement>(CURRENT_LINK)) {
    if (link.dataset.sec === currentId) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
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
  currentOnPage: () => string | null;
};

function useModalPanel({
  panelRef,
  closeRef,
  drawerOpen,
  settleDrawer,
  currentOnPage,
}: ModalPanel) {
  const settleExitRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (!drawerOpen || !panel) return;
    settleExitRef.current?.();
    markCurrent(panel, currentOnPage());
    panel.showModal();
    document.documentElement.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    const current = panel.querySelector<HTMLElement>(CURRENT_STOP_SELECTOR);
    (current ?? closeRef.current)?.focus();
    let follower: Follower | undefined;
    let closed = false;
    import('@/features/chrome/ui/SectionMenu/follow').then(({ follow }) => {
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
  }, [panelRef, closeRef, drawerOpen, settleDrawer, currentOnPage]);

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

function useCurrentOnPage() {
  const { store, route, locale } = useSectionNavigation();
  return useCallback(
    () => (route === LOCALE_HOME_PATH[locale] ? store.get().currentId : null),
    [route, locale, store],
  );
}

function useMarkedCurrent(panelRef: RefObject<HTMLDialogElement | null>) {
  const { route, locale } = useSectionNavigation();
  const currentId = useCurrentSection();
  const current = route === LOCALE_HOME_PATH[locale] ? currentId : null;
  useEffect(() => {
    if (panelRef.current) markCurrent(panelRef.current, current);
  }, [panelRef, current]);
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

export function SectionNavigation({ body, extra }: { body?: ReactNode; extra?: ReactNode }) {
  const { store, openDrawer, closeDrawer, settleDrawer, jump, copy, locale } =
    useSectionNavigation();
  const drawerOpen = useDrawerOpen();
  const panelRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const currentOnPage = useCurrentOnPage();

  useMarkedCurrent(panelRef);
  useNativeOpenTakeover(panelRef, openDrawer);
  useModalPanel({ panelRef, closeRef, drawerOpen, settleDrawer, currentOnPage });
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
              {SECTION_MENU_COPY[locale].close}
            </button>
            <DrawerMotionControl />
            <LanguageSwitch className="menu-lang" />
          </div>
          {body}
          {extra ? <div className="menu-extra">{extra}</div> : null}
        </div>
      </dialog>
    </div>
  );
}
