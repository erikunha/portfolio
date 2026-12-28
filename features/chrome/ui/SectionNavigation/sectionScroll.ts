import { MAIN_CONTENT_ID } from '@/components/PageMain';
import { cancelPendingAlignment, scrollToStart } from '@/lib/dom/scroll-align';
import { HOME_SECTION_ID } from '@/lib/dom/section-spy';
import { motionInEffect } from '@/lib/motion/motion';

function scrollBehavior(): ScrollBehavior {
  return motionInEffect() ? 'smooth' : 'auto';
}

export function jumpTarget(id: string): HTMLElement | null {
  return document.getElementById(id === HOME_SECTION_ID ? MAIN_CONTENT_ID : id);
}

export function jumpToSection(id: string): boolean {
  const target = jumpTarget(id);
  if (!target) return false;
  cancelPendingAlignment();
  const behavior = scrollBehavior();
  if (id === HOME_SECTION_ID) window.scrollTo({ top: 0, behavior });
  else scrollToStart(target, behavior);
  target.focus({ preventScroll: true });
  window.history.replaceState(
    null,
    '',
    id === HOME_SECTION_ID ? window.location.pathname + window.location.search : `#${id}`,
  );
  return true;
}
