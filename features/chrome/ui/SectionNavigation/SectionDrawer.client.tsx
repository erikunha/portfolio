'use client';

import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useEffect,
  useRef,
} from 'react';
import { externalLinkProps } from '@/components/ExternalLink';
import { StatusDot } from '@/components/StatusDot';
import { hrefLangOf } from '@/content/href-lang';
import { MOTION_STATE_SEPARATOR } from '@/content/motion-toggle';
import { NavItem } from '@/design-system';
import { joinClassNames } from '@/lib/class-names/join-class-names';
import { longestTransitionMs } from '@/lib/dom/longest-transition-ms';
import { DRAWER_ID } from './navigationIds';
import {
  useCurrentSection,
  useDrawerOpen,
  useMotionOn,
  useMotionState,
  useSectionNavigation,
} from './SectionNavigationProvider.client';

const POSITION_DIGITS = 2;
const formatSectionNumber = (order: number) => String(order).padStart(POSITION_DIGITS, '0');
const TRAPPED_CONTROLS = 'a[href], button';
const CURRENT_ITEM = '[aria-current]';
const SCROLL_LOCK_ATTRIBUTE = 'data-scroll-locked';
const EXIT_PROPERTY = 'transform';
const EXITING_ATTRIBUTE = 'data-exiting';
const EXIT_FALLBACK_SLACK_MS = 50;
const EXIT_START_CAP_MS = 1000;
const NO_ELAPSED_TIME = 0;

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
    panel.showModal();
    document.documentElement.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    const current = panel.querySelector<HTMLElement>(CURRENT_ITEM);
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
  const { toggleMotion, copy } = useSectionNavigation();
  const motionOn = useMotionOn();
  const motionState = useMotionState();
  return (
    <div className="menu-controls">
      <button
        type="button"
        className="menu-motion"
        data-motion-toggle=""
        aria-pressed={motionOn}
        onClick={toggleMotion}
      >
        <StatusDot blink />
        <span>{copy.motionLabel}</span>
        <span aria-hidden="true">
          {MOTION_STATE_SEPARATOR}
          <span data-motion-state="">{motionState}</span>
        </span>
      </button>
    </div>
  );
}

function DrawerSections() {
  const { jump, copy, chrome } = useSectionNavigation();
  const currentId = useCurrentSection();
  return (
    <nav id="section-nav" aria-label={copy.navLabel}>
      {chrome.drawerGroups.map((group) => {
        const titleId = `menu-group-${group.id}`;
        return (
          <div key={group.id} className="menu-group">
            <span className="menu-group-title" id={titleId}>
              {group.title}
            </span>
            <ul aria-labelledby={titleId}>
              {group.sections.map(({ id, label, order, href }) => (
                <li key={id}>
                  <NavItem
                    href={href}
                    label={label}
                    index={formatSectionNumber(order)}
                    current={id === currentId}
                    onClick={(event) => jump(event, id)}
                  />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function DrawerSiteLinks() {
  const { chrome, locale } = useSectionNavigation();
  return (
    <ul className="menu-foot">
      {chrome.navigation.siteLinks.map(({ label, index, href, external, accessibleName }) => (
        <li key={href}>
          <NavItem
            href={href}
            hrefLang={hrefLangOf(locale, href)}
            label={label}
            index={index}
            aria-label={accessibleName}
            {...externalLinkProps(external)}
          />
        </li>
      ))}
    </ul>
  );
}

const CLOSE_GLYPH = '[ X ]';

export function SectionNavigation({ extra }: { extra?: ReactNode }) {
  const { store, closeDrawer, settleDrawer, copy } = useSectionNavigation();
  const drawerOpen = useDrawerOpen();
  const panelRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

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

  return (
    <div className="section-nav-root">
      <dialog
        ref={panelRef}
        id={DRAWER_ID}
        className={joinClassNames('section-menu', drawerOpen && 'is-open')}
        aria-label={copy.drawerLabel}
        onCancel={onCancel}
        onClose={onClose}
        onClick={onPanelClick}
      >
        <div className="menu-head">
          <span className="menu-title">{copy.title}</span>
          <button
            ref={closeRef}
            type="button"
            className="menu-close"
            aria-label={copy.closeDrawer}
            onClick={() => closeDrawer(true)}
          >
            <span aria-hidden="true">{CLOSE_GLYPH}</span>
          </button>
        </div>
        <DrawerMotionControl />
        <DrawerSections />
        {extra ? <div className="menu-extra">{extra}</div> : null}
        <DrawerSiteLinks />
      </dialog>
      <div className={joinClassNames('menu-scrim', drawerOpen && 'is-open')} aria-hidden="true" />
    </div>
  );
}
