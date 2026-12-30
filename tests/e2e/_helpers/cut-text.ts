import { settleFrames } from '@/tests/e2e/_helpers/geometry';
import type { Page } from '@/tests/e2e/_helpers/test';

export const REPORTED_TEXT_CHARS = 40;
const CUT_TOLERANCE_PX = 1;
const CUT_ON_PURPOSE = [
  { selector: '.sr-only', reason: 'text for screen readers that is never drawn' },
  {
    selector: '.skip-to-content:not(:focus), .mixer-skip-link:not(:focus)',
    reason: 'a skip link that is drawn once it takes the focus',
  },
  {
    selector: '.footer-netstat thead',
    reason: 'column names kept for screen readers where the table stacks into cards',
  },
  {
    selector: '.career-graph, .career-graph-gap',
    reason: 'a drawn branch line, longer than any row and cut at the row height',
  },
  {
    selector: 'body:not([data-motion="reduce"]) .links-ticker-track',
    reason: 'a moving ticker; with MOTION off it wraps, which its own test reads',
  },
  {
    selector: '.links-watch-desc',
    reason: 'a four line preview of a video description that the video page shows in full',
  },
] as const;

export async function waitForFiniteAnimations(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.timeline !== document.timeline ||
          animation.playState !== 'running' ||
          animation.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY,
      ),
  );
}

export async function cutText(page: Page): Promise<string[]> {
  await settleFrames(page);
  await waitForFiniteAnimations(page);
  const scan = await page.evaluateHandle(
    ([allowed, tolerance, textChars]) => {
      type Span = { start: number; end: number };
      const clips = (overflow: string) => overflow === 'hidden' || overflow === 'clip';
      const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll';
      const outside = (text: Span, box: Span) =>
        text.start < box.start - tolerance || text.end > box.end + tolerance;
      const clamp = (text: Span, box: Span) => ({
        start: Math.min(Math.max(text.start, box.start), box.end),
        end: Math.max(Math.min(text.end, box.end), box.start),
      });
      const pixels = (value: string, size: number) => {
        if (/[a-z]\(/.test(value.replaceAll('calc(', ''))) return Number.NaN;
        const terms = [...value.matchAll(/([+-]\s+)?(-?[\d.]+(?:e-?\d+)?)(px|%)?/g)];
        if (terms.length === 0) return Number.NaN;
        return terms.reduce((sum, [, sign, amount, unit]) => {
          const length = unit === '%' ? (Number(amount) / 100) * size : Number(amount);
          return sum + (sign?.startsWith('-') ? -length : length);
        }, 0);
      };
      const clipPathArea = (box: Element, clipPath: string) => {
        const inset = /^inset\((.*)\)$/.exec(clipPath)?.[1];
        const sides = inset?.split(' round ')[0]?.match(/calc\([^()]*\)|\S+/g) ?? [];
        const [top = '', right = top, bottom = top, left = right] = sides;
        const bounds = box.getBoundingClientRect();
        const x = {
          start: bounds.left + pixels(left, bounds.width),
          end: bounds.right - pixels(right, bounds.width),
        };
        const y = {
          start: bounds.top + pixels(top, bounds.height),
          end: bounds.bottom - pixels(bottom, bounds.height),
        };
        return [x.start, x.end, y.start, y.end].some(Number.isNaN) ? null : { x, y };
      };
      const paddingBox = (box: Element) => {
        const bounds = box.getBoundingClientRect();
        if (box instanceof HTMLInputElement) {
          const style = getComputedStyle(box);
          return {
            x: {
              start: bounds.left + parseFloat(style.borderLeftWidth),
              end: bounds.right - parseFloat(style.borderRightWidth),
            },
            y: {
              start: bounds.top + parseFloat(style.borderTopWidth),
              end: bounds.bottom - parseFloat(style.borderBottomWidth),
            },
          };
        }
        const left = bounds.left + box.clientLeft;
        const top = bounds.top + box.clientTop;
        return {
          x: { start: left, end: left + box.clientWidth },
          y: { start: top, end: top + box.clientHeight },
        };
      };
      const isCut = (owner: Element, rect: DOMRect) => {
        let x = { start: rect.left, end: rect.right };
        let y = { start: rect.top, end: rect.bottom };
        let position = 'static';
        for (let box: Element | null = owner; box; box = box.parentElement) {
          if (box === document.body || box === document.documentElement) break;
          const style = getComputedStyle(box);
          if (style.clipPath !== 'none') {
            const area = clipPathArea(box, style.clipPath);
            if (!area || outside(x, area.x) || outside(y, area.y)) return true;
          }
          const sized = box.clientWidth !== 0 || box.clientHeight !== 0;
          if (sized && /paint|strict|content/.test(style.contain)) {
            const inner = paddingBox(box);
            if (outside(x, inner.x) || outside(y, inner.y)) return true;
          }
          const escaped =
            (position === 'absolute' && style.position === 'static') || position === 'fixed';
          if (escaped && style.transform === 'none') continue;
          position = style.position;
          if (!sized) continue;
          const inner = paddingBox(box);
          if (clips(style.overflowX) && outside(x, inner.x)) return true;
          if (clips(style.overflowY) && outside(y, inner.y)) return true;
          if (scrolls(style.overflowX)) x = clamp(x, inner.x);
          if (scrolls(style.overflowY)) y = clamp(y, inner.y);
        }
        return outside(x, { start: 0, end: document.documentElement.clientWidth });
      };

      const cutPlaceholder = (field: HTMLInputElement | HTMLTextAreaElement) => {
        const style = getComputedStyle(field);
        const { x, y } = paddingBox(field);
        const left = x.start + parseFloat(style.paddingLeft);
        const top = y.start + parseFloat(style.paddingTop);
        const width = x.end - parseFloat(style.paddingRight) - left;
        const height = y.end - parseFloat(style.paddingBottom) - top;
        const wraps = field instanceof HTMLTextAreaElement;
        const probe = document.createElement('div');
        Object.assign(probe.style, {
          position: 'absolute',
          visibility: 'hidden',
          width: wraps ? `${width}px` : 'max-content',
          whiteSpace: wraps ? 'pre-wrap' : 'pre',
          overflowWrap: 'break-word',
          fontFamily: style.fontFamily,
          fontSize: style.fontSize,
          fontStyle: style.fontStyle,
          fontWeight: style.fontWeight,
          fontStretch: style.fontStretch,
          letterSpacing: style.letterSpacing,
          wordSpacing: style.wordSpacing,
          textTransform: style.textTransform,
          textIndent: style.textIndent,
          lineHeight: style.lineHeight,
        });
        probe.textContent = field.placeholder;
        document.body.append(probe);
        const drawn = probe.getBoundingClientRect();
        probe.remove();
        if (wraps ? drawn.height > height + tolerance : drawn.width > width + tolerance)
          return true;
        const line = Math.min(drawn.height, height);
        const start = wraps ? top : top + (height - line) / 2;
        return isCut(field, new DOMRect(left, start, Math.min(drawn.width, width), line));
      };
      const shown = (node: Element) =>
        node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        !allowed.some((selector) => node.closest(selector));
      const label = (node: Element, text: string) => {
        const classes = [...node.classList].map((name) => `.${name}`).join('');
        return `${node.localName}${classes} "${text.trim().slice(0, textChars)}"`;
      };

      const found = new Set<string>();
      const rechecks: { subject: Element; report: string; cut: () => boolean }[] = [];
      const record = (owner: Element, text: string, cut: () => boolean) => {
        if (!shown(owner) || !cut()) return;
        const report = label(owner, text);
        for (let box: Element | null = owner; box; box = box.parentElement) {
          for (const { timeline, effect } of box.getAnimations()) {
            if (
              typeof ViewTimeline !== 'undefined' &&
              timeline instanceof ViewTimeline &&
              effect instanceof KeyframeEffect &&
              effect.getKeyframes().some((frame) => 'clipPath' in frame)
            ) {
              rechecks.push({ subject: timeline.subject, report, cut });
              return;
            }
          }
        }
        found.add(report);
      };
      for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input[placeholder], textarea[placeholder]',
      )) {
        if (field.value === '') record(field, field.placeholder, () => cutPlaceholder(field));
      }
      const range = document.createRange();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const owner = node.parentElement;
        if (!owner || !node.textContent?.trim()) continue;
        record(owner, node.textContent, () => {
          range.selectNodeContents(node);
          return [...range.getClientRects()].some((rect) => isCut(owner, rect));
        });
      }
      return (function* remeasure() {
        for (const { subject, report, cut } of rechecks) {
          const positions = [];
          for (let box = subject.parentElement; box; box = box.parentElement) {
            positions.push({ box, top: box.scrollTop, left: box.scrollLeft });
          }
          try {
            subject.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            yield;
            if (cut()) found.add(report);
          } finally {
            for (const { box, top, left } of positions) {
              box.scrollTo({ top, left, behavior: 'instant' });
            }
          }
        }
        return [...found];
      })();
    },
    [
      CUT_ON_PURPOSE.map(({ selector }) => selector),
      CUT_TOLERANCE_PX,
      REPORTED_TEXT_CHARS,
    ] as const,
  );
  try {
    for (;;) {
      const result = await scan.evaluate((iterator) => iterator.next());
      if (result.done) return result.value;
      await settleFrames(page);
    }
  } finally {
    try {
      await scan.evaluate((iterator) => iterator.return([]));
    } finally {
      await scan.dispose();
    }
  }
}
