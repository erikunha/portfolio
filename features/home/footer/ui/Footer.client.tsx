'use client';

import { type ReactNode, type RefObject, useCallback, useEffect, useRef } from 'react';
import { MAIN_CONTENT_ID } from '@/components/PageMain';
import type { FooterContent } from '@/content/footer.schema';
import { hasModifier } from '@/lib/dom/has-modifier';
import { isRendered } from '@/lib/dom/is-rendered';
import { afterActivation } from '@/lib/dom/prerender.client';
import { useLastRef } from '@/lib/state/request-refs.client';
import { pad2 } from '@/lib/time/time';
import { useCommandCount, useScrollDepth, useSeenSections, useUptime } from './session-counters';

const EMPTY_SECTION_IDS: string[] = [];
const EDITABLE_SELECTOR =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';
const HEADING_SELECTOR = 'main h1, main [role="heading"][aria-level="1"]';
const FOOTER_SELECTOR = 'footer';
const SCROLL_BEHAVIOR = 'instant';
const HOME_SELECTOR = `#${MAIN_CONTENT_ID}`;
export function SessionCounters({
  children,
  sectionIds = EMPTY_SECTION_IDS,
}: {
  children?: ReactNode;
  sectionIds?: string[];
}) {
  const ref = useRef<HTMLDivElement>(null);

  useUptime(ref);
  useScrollDepth(ref);
  useCommandCount(ref);
  useSeenSections(ref, sectionIds);

  return <div ref={ref}>{children}</div>;
}

export function HaltClock({ label }: { label: string }) {
  const clock = useRef<HTMLElement>(null);
  useEffect(
    () =>
      afterActivation(() => {
        const now = new Date();
        if (clock.current)
          clock.current.textContent = [now.getHours(), now.getMinutes(), now.getSeconds()]
            .map(pad2)
            .join(':');
      }),
    [],
  );
  return (
    <span className="footer-halted-at">
      {label} <b ref={clock} data-sess="halt" data-volatile />
    </span>
  );
}

function useReboot(announcement: string) {
  const status = useRef<HTMLParagraphElement>(null);
  const announcementFrame = useRef<number | undefined>(undefined);
  const reboot = useCallback((): boolean => {
    const heading = Array.from(document.querySelectorAll<HTMLElement>(HEADING_SELECTOR)).find(
      isRendered,
    );
    if (!heading) return false;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: SCROLL_BEHAVIOR });
    if (status.current) status.current.textContent = '';
    if (announcementFrame.current !== undefined) cancelAnimationFrame(announcementFrame.current);
    announcementFrame.current = requestAnimationFrame(() => {
      if (status.current) status.current.textContent = announcement;
    });
    return true;
  }, [announcement]);

  useEffect(
    () => () => {
      if (announcementFrame.current !== undefined) cancelAnimationFrame(announcementFrame.current);
    },
    [],
  );

  return { status, reboot };
}

function isRebootKeystroke(event: Event, key: string): boolean {
  if (!(event instanceof KeyboardEvent)) return false;
  if (event.defaultPrevented || event.repeat || hasModifier(event)) return false;
  if (event.target instanceof Element && event.target.closest(EDITABLE_SELECTOR)) return false;
  return event.key.toLowerCase() === key.toLowerCase();
}

function useRebootKey(
  anchor: RefObject<HTMLAnchorElement | null>,
  key: string,
  reboot: () => boolean,
) {
  useEffect(() => {
    const scope = anchor.current?.closest(FOOTER_SELECTOR);
    if (!scope) return;
    const onKeyDown = (event: Event) => {
      if (isRebootKeystroke(event, key) && reboot()) event.preventDefault();
    };
    scope.addEventListener('keydown', onKeyDown);
    return () => scope.removeEventListener('keydown', onKeyDown);
  }, [anchor, key, reboot]);
}

export function RebootControl({ copy }: { copy: FooterContent['reboot'] }) {
  const link = useRef<HTMLAnchorElement>(null);
  const { status, reboot } = useReboot(copy.announcement);
  useRebootKey(link, copy.key, reboot);

  return (
    <>
      <a
        className="footer-reboot"
        href={HOME_SELECTOR}
        aria-label={copy.label}
        aria-keyshortcuts={copy.key}
        data-touch-label={copy.touch}
        ref={link}
        onClick={(event) => {
          if (reboot()) event.preventDefault();
        }}
      >
        <span className="footer-reboot-keys">
          {copy.before} <kbd>{copy.key}</kbd> {copy.after}
        </span>
      </a>
      <p
        className="sr-only"
        role="status"
        aria-live="polite"
        ref={status}
        data-testid="footer-reboot-status"
      />
    </>
  );
}

export function SessionReceipt({ copy }: { copy: FooterContent['receipt'] }) {
  const ref = useLastRef();
  if (ref === null) return null;
  return (
    <p className="footer-receipt" data-testid="footer-receipt">
      <span className="footer-receipt-id">{copy.label}</span>
    </p>
  );
}
