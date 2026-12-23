import type { Page } from '@playwright/test';

const CUT_TOLERANCE_PX = 1;
const LABEL_LENGTH = 40;

export function contentCutBySections(page: Page): Promise<{ sections: number; cuts: string[] }> {
  return page.evaluate(
    ([tolerance, labelLength]) => {
      const controls = 'a[href], button, input, select, textarea, summary';
      const clips = (element: Element) => {
        const style = getComputedStyle(element);
        return (
          style.overflowX !== 'visible' ||
          style.overflowY !== 'visible' ||
          style.contentVisibility === 'auto' ||
          /paint|strict|content/.test(style.contain)
        );
      };
      const movesOrHidden = (element: Element, section: Element) => {
        for (let node: Element | null = element; node && node !== section; ) {
          const style = getComputedStyle(node);
          if (
            style.animationName !== 'none' ||
            style.clipPath === 'inset(50%)' ||
            node.getAnimations().length > 0
          ) {
            return true;
          }
          node = node.parentElement;
        }
        return false;
      };
      const cutOf = (rect: DOMRect, from: Element | null, section: Element) => {
        let { left, right, top, bottom } = rect;
        for (let node = from; node && node !== section; node = node.parentElement) {
          if (!clips(node)) continue;
          const box = node.getBoundingClientRect();
          left = Math.max(left, box.left);
          right = Math.min(right, box.right);
          top = Math.max(top, box.top);
          bottom = Math.min(bottom, box.bottom);
        }
        if (right - left <= tolerance || bottom - top <= tolerance) return null;
        const box = section.getBoundingClientRect();
        const style = getComputedStyle(section);
        const sides = [
          { side: 'left', px: box.left + Number.parseFloat(style.borderLeftWidth) - left },
          { side: 'right', px: right - box.right + Number.parseFloat(style.borderRightWidth) },
          { side: 'top', px: box.top + Number.parseFloat(style.borderTopWidth) - top },
          { side: 'bottom', px: bottom - box.bottom + Number.parseFloat(style.borderBottomWidth) },
        ];
        const worst = sides.reduce((a, b) => (b.px > a.px ? b : a));
        return worst.px > tolerance ? worst : null;
      };
      const boxesIn = (section: Element) => {
        const found: { element: Element; from: Element | null; label: string; rect: DOMRect }[] =
          [];
        const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const element = node.parentElement;
          const label = node.textContent?.trim() ?? '';
          if (!element || label === '') continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) {
            found.push({ element, from: element, label, rect });
          }
        }
        for (const element of section.querySelectorAll(controls)) {
          const label = element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '';
          for (const rect of element.getClientRects()) {
            found.push({ element, from: element.parentElement, label, rect });
          }
        }
        return found;
      };
      const scrolls = (element: Element) => /auto|scroll/.test(getComputedStyle(element).overflowX);
      const sections = [...document.querySelectorAll<HTMLElement>('main section')].filter(
        (section) => section.getClientRects().length > 0 && clips(section) && !scrolls(section),
      );
      const inline = sections.map((section) => section.style.contentVisibility);
      const cuts = new Set<string>();
      try {
        for (const section of sections) section.style.contentVisibility = 'visible';
        for (const section of sections) {
          for (const { element, from, label, rect } of boxesIn(section)) {
            const shown = element.checkVisibility({
              opacityProperty: true,
              visibilityProperty: true,
            });
            if (!shown || movesOrHidden(element, section)) continue;
            const cut = cutOf(rect, from, section);
            if (!cut) continue;
            const name = section.id ? `#${section.id}` : section.className;
            cuts.add(
              `${name} "${label.slice(0, labelLength)}" cut ${Math.round(cut.px)}px on the ${cut.side}`,
            );
          }
        }
      } finally {
        sections.forEach((section, index) => {
          section.style.contentVisibility = inline[index] ?? '';
        });
      }
      return { sections: sections.length, cuts: [...cuts] };
    },
    [CUT_TOLERANCE_PX, LABEL_LENGTH] as const,
  );
}
