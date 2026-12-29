import { SCROLL_LOCK_ATTRIBUTE } from '@/lib/dom/events';

const VISIBILITY_CHANGE = 'visibilitychange';

export function watchPageVisibility(report: (visible: boolean) => void): () => void {
  const root = document.documentElement;
  const update = () => report(!document.hidden && !root.hasAttribute(SCROLL_LOCK_ATTRIBUTE));
  const observer = new MutationObserver(update);
  observer.observe(root, { attributeFilter: [SCROLL_LOCK_ATTRIBUTE] });
  document.addEventListener(VISIBILITY_CHANGE, update);
  update();
  return () => {
    observer.disconnect();
    document.removeEventListener(VISIBILITY_CHANGE, update);
  };
}
