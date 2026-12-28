import type { Locator } from '@playwright/test';

export type FitFaults = {
  measured: number;
  outside: string[];
  split: string[];
  controls: string[];
};

export function fitFaults(
  root: Locator,
  { frames, controls }: { frames: string; controls: string },
): Promise<FitFaults> {
  return root.evaluate(
    (element, { frameSelector, controlSelector }) => {
      const word = /[^ \t\n\-‐-―·/]+-?/g;
      const skipped = '.sr-only, .mixer-skip-link, [hidden], svg';
      const slack = 1;
      const viewport = document.documentElement.clientWidth;
      const outside = new Set<string>();
      const split = new Set<string>();
      const stray = new Set<string>();
      let measured = 0;

      const contentBox = (node: Element) => {
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const side = (name: 'Left' | 'Right') =>
          Number.parseFloat(style[`padding${name}`]) +
          Number.parseFloat(style[`border${name}Width`]);
        return { left: box.left + side('Left'), right: box.right - side('Right') };
      };
      const clipEdges = (node: Element) => {
        let clip = node.parentElement;
        while (clip && clip !== document.body && getComputedStyle(clip).overflowX === 'visible') {
          clip = clip.parentElement;
        }
        if (!clip || clip === document.body) return { left: 0, right: viewport };
        const box = clip.getBoundingClientRect();
        return { left: Math.max(box.left, 0), right: Math.min(box.right, viewport) };
      };
      const blockOf = (node: Element) => {
        let block = node;
        while (block.parentElement && getComputedStyle(block).display === 'inline') {
          block = block.parentElement;
        }
        return block;
      };
      const frameOf = (node: Element) => node.closest(frameSelector) ?? element;

      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!parent || parent.closest(skipped)) continue;
        if (!parent.checkVisibility({ visibilityProperty: true })) continue;
        const clip = clipEdges(parent);
        const own = blockOf(parent).getBoundingClientRect();
        const frame = contentBox(frameOf(parent));
        const left = Math.max(clip.left, own.left, frame.left) - slack;
        const right = Math.min(clip.right, own.right, frame.right) + slack;
        for (const match of (node.textContent ?? '').matchAll(word)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          const rects = [...range.getClientRects()].filter((rect) => rect.width > 1);
          if (rects.length === 0) continue;
          measured += 1;
          if (rects.some((rect) => rect.left < left || rect.right > right)) outside.add(match[0]);
          const lines = new Set(rects.map((rect) => Math.round(rect.top))).size;
          const width = rects.reduce((sum, rect) => sum + rect.width, 0);
          if (lines > 1 && width <= frame.right - frame.left) split.add(match[0]);
        }
      }

      for (const control of element.querySelectorAll(controlSelector)) {
        if (!control.checkVisibility() || control.closest(skipped)) continue;
        const box = control.getBoundingClientRect();
        if (box.width <= slack) continue;
        const clip = clipEdges(control);
        const frame = contentBox(frameOf(control));
        if (
          box.left < Math.max(clip.left, frame.left) - slack ||
          box.right > Math.min(clip.right, frame.right) + slack
        ) {
          stray.add(
            control.getAttribute('aria-label') ??
              control.closest('[aria-label]')?.getAttribute('aria-label') ??
              control.className,
          );
        }
      }

      return { measured, outside: [...outside], split: [...split], controls: [...stray] };
    },
    { frameSelector: frames, controlSelector: controls },
  );
}
