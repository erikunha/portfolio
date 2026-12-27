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
import { MOTION_STATE_SEPARATOR, TOPBAR_MOTION_LABEL } from '@/content/nav';
import type { SiteLink } from '@/content/navigation';
import { LOCALE_HOME_PATH } from '@/content/site-locale';
import { NavItem } from '@/design-system';
import { joinClassNames } from '@/lib/class-names/join-class-names';
import { longestTransitionMs } from '@/lib/dom/longest-transition-ms';
import { LanguageSwitch } from './LanguageSwitch.client';
import { NavIcon } from './MenuTrigger.client';
import { CURRENT_STOP_SELECTOR, DRAWER_ID } from './navigationIds';
import {
  useCurrentSection,
  useDrawerOpen,
  useMotionOn,
  useMotionState,
  useSectionNavigation,
} from './SectionNavigationProvider.client';

const TRAPPED_CONTROLS = 'a[href], button';
const SCROLL_LOCK_ATTRIBUTE = 'data-scroll-locked';
const EXIT_PROPERTY = 'transform';
const EXITING_ATTRIBUTE = 'data-exiting';
const EXIT_FALLBACK_SLACK_MS = 50;
const EXIT_START_CAP_MS = 1000;
const NO_ELAPSED_TIME = 0;
const STOP_ATTRIBUTE = 'data-stop';
const STOP_LENGTH_PROPERTY = '--stop-length';
const NATIVE_OPEN_SELECTOR = ':popover-open';
const FOOT_LINK_SELECTOR = '.menu-foot a';
const CLOSE_ICON_PATH = 'M6 6l12 12M18 6 6 18';

const isExitSlide = (animation: Animation): animation is CSSTransition =>
  'transitionProperty' in animation && animation.transitionProperty === EXIT_PROPERTY;

const findExitSlide = (panel: HTMLDialogElement): CSSTransition | undefined =>
  typeof panel.getAnimations === 'function' ? panel.getAnimations().find(isExitSlide) : undefined;

const ignoreCancelledStart = () => undefined;

const hasStarted = (slide: CSSTransition): boolean => !slide.pending && slide.startTime !== null;

function slideOut(panel: HTMLDialogElement, slideMs: number, onDone: () => void): () => void {
  const onTransitionEnd = (event: TransitionEvent) => {
    if (event.target !== panel || event.propertyName !== EXIT_PROPERTY) return;
    if (event.elapsedTime !== NO_ELAPSED_TIME) done();
  };
  const slide = findExitSlide(panel);
  let settled = false;
  let startTimer: ReturnType<typeof setTimeout> | undefined;
  const fallbackMs = slideMs + EXIT_FALLBACK_SLACK_MS;
  const capTimer = setTimeout(
    () => done(),
    slide ? Math.max(EXIT_START_CAP_MS, fallbackMs) : fallbackMs,
  );
  const armFromStart = (started: CSSTransition) => {
    if (settled) return;
    const leftMs = slideMs - Number(started.currentTime);
    startTimer = setTimeout(() => done(), leftMs + EXIT_FALLBACK_SLACK_MS);
  };
  const done = () => {
    settled = true;
    clearTimeout(capTimer);
    clearTimeout(startTimer);
    panel.removeEventListener('transitionend', onTransitionEnd);
    onDone();
    panel.removeAttribute(EXITING_ATTRIBUTE);
    panel.inert = false;
    panel.close();
  };
  if (slide && hasStarted(slide)) armFromStart(slide);
  else if (slide) slide.ready.then(() => armFromStart(slide), ignoreCancelledStart);
  panel.addEventListener('transitionend', onTransitionEnd);
  return done;
}

function spaceStopsByPage(panel: HTMLElement) {
  let previous: HTMLElement | undefined;
  let from = 0;
  for (const stop of panel.querySelectorAll<HTMLElement>(`[${STOP_ATTRIBUTE}]`)) {
    const section = document.getElementById(stop.getAttribute(STOP_ATTRIBUTE) ?? '');
    if (!section) continue;
    const top = previous ? section.getBoundingClientRect().top + window.scrollY : 0;
    previous?.style.setProperty(STOP_LENGTH_PROPERTY, String(Math.round(top - from)));
    previous = stop;
    from = top;
  }
}

function markCurrentPage(panel: HTMLElement) {
  for (const link of panel.querySelectorAll<HTMLAnchorElement>(FOOT_LINK_SELECTOR)) {
    link.removeAttribute('aria-current');
    if (link.pathname === location.pathname) link.setAttribute('aria-current', 'page');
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

function useModalPanel(
  panelRef: RefObject<HTMLDialogElement | null>,
  closeRef: RefObject<HTMLButtonElement | null>,
  drawerOpen: boolean,
  settleDrawer: () => void,
) {
  const settleExitRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (!drawerOpen || !panel) return;
    settleExitRef.current?.();
    spaceStopsByPage(panel);
    markCurrentPage(panel);
    panel.showModal();
    document.documentElement.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    const current = panel.querySelector<HTMLElement>(CURRENT_STOP_SELECTOR);
    (current ?? closeRef.current)?.focus();
    return () => {
      const slideMs = panel.open ? longestTransitionMs(panel) : 0;
      document.documentElement.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
      if (slideMs === 0) {
        panel.close();
        settleDrawer();
        return;
      }
      panel.setAttribute(EXITING_ATTRIBUTE, '');
      panel.close();
      panel.inert = true;
      panel.show();
      settleDrawer();
      settleExitRef.current = slideOut(panel, slideMs, () => {
        settleExitRef.current = null;
      });
    };
  }, [panelRef, closeRef, drawerOpen, settleDrawer]);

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

function DrawerStops() {
  const { jump, copy, chrome, route, locale } = useSectionNavigation();
  const currentId = useCurrentSection();
  const onSectionsPage = useSyncExternalStore(
    subscribeNothing,
    () => route === LOCALE_HOME_PATH[locale],
    () => false,
  );
  return (
    <nav id="section-nav" aria-label={copy.navLabel}>
      <ul>
        {chrome.stops.map(({ id, label, href, prominent }) => {
          const current = onSectionsPage && id === currentId;
          return (
            <li key={id} data-stop={id}>
              <NavItem
                href={href}
                label={
                  <>
                    {label}
                    {current ? (
                      <span className="menu-you" aria-hidden="true">
                        {copy.youAreHere}
                      </span>
                    ) : null}
                  </>
                }
                current={current}
                data-prominent={prominent || undefined}
                onClick={(event) => jump(event, id)}
              />
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function DrawerSiteLinks({ className, links }: { className: string; links: readonly SiteLink[] }) {
  return (
    <ul className={className}>
      {links.map(({ label, href, external, accessibleName }) => (
        <li key={href}>
          <NavItem
            href={href}
            label={label}
            aria-label={accessibleName}
            {...(external ? { index: EXTERNAL_GLYPH, ...externalLinkProps(external) } : {})}
          />
        </li>
      ))}
    </ul>
  );
}

const EXTERNAL_GLYPH = '\u2197';
const ACTION_LINKS = 2;

export function SectionNavigation({ extra }: { extra?: ReactNode }) {
  const { store, openDrawer, closeDrawer, settleDrawer, copy, chrome } = useSectionNavigation();
  const drawerOpen = useDrawerOpen();
  const panelRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useNativeOpenTakeover(panelRef, openDrawer);
  useModalPanel(panelRef, closeRef, drawerOpen, settleDrawer);
  useFocusTrap(panelRef, drawerOpen);

  const onCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    closeDrawer(true);
  };

  const onClose = (event: SyntheticEvent<HTMLDialogElement>) => {
    if (!event.currentTarget.open && store.get().drawerOpen) closeDrawer(true);
  };

  const onPanelClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) closeDrawer(true);
  };

  const { siteLinks } = chrome.navigation;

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
        <div className="menu-body">
          <div className="menu-top">
            <button
              ref={closeRef}
              type="button"
              className="menu-close"
              aria-label={copy.closeDrawer}
              popoverTarget={DRAWER_ID}
              popoverTargetAction="hide"
              onClick={() => closeDrawer(true)}
            >
              <NavIcon path={CLOSE_ICON_PATH} focusable={false} />
            </button>
            <DrawerMotionControl />
            <LanguageSwitch className="menu-lang" />
          </div>
          <div className="menu-line">
            <DrawerStops />
            {extra ? <div className="menu-extra">{extra}</div> : null}
          </div>
          <div className="menu-foot">
            <DrawerSiteLinks className="menu-actions" links={siteLinks.slice(0, ACTION_LINKS)} />
            <DrawerSiteLinks className="menu-more" links={siteLinks.slice(ACTION_LINKS)} />
          </div>
        </div>
      </dialog>
      <div className={joinClassNames('menu-scrim', drawerOpen && 'is-open')} aria-hidden="true" />
    </div>
  );
}
