import type { Page } from '@playwright/test';
import { WIDTH } from './geometry';
import { injectCss } from './inject-css';

export const WORD_VIEWPORTS = [
  { width: WIDTH.PHONE_NARROW, height: 800 },
  { width: WIDTH.PHONE_COMPACT, height: 800 },
  { width: WIDTH.TABLET, height: 1024 },
] as const;

export const ORPHAN_MAX_CHARS = 5;
const MAX_SCROLL_STEPS = 400;
const UNPAINT_RULE = '*, *::before, *::after { visibility: hidden !important; }';
const FRAME_WAIT_MS = 100;
const VIEW_REPORT_LIMIT_MS = 10_000;
const SETTLE_FRAMES = 2;
const ALLOWED_BREAK_AFTER = '_/.@';
const REQUIRED_REGIONS = 1;

export type WordFinding = { word: string; host: string; breaks: string };

const CODE_SAMPLES = 'pre';
const SKIPPED_TAGS = `script, style, noscript, canvas, svg, .sr-only, ${CODE_SAMPLES}`;

export async function renderEverything(page: Page, maxSteps = MAX_SCROLL_STEPS): Promise<void> {
  await injectCss(page, '* { content-visibility: visible !important; }');
  const removeUnpaint = await injectCss(page, UNPAINT_RULE);
  try {
    await page.evaluate(
      async ([frameWaitMs, stepLimit, reportLimitMs]) => {
        const nextFrame = () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => resolve());
            setTimeout(resolve, Number(frameWaitMs));
          });
        const viewReported = () =>
          new Promise<void>((resolve, reject) => {
            const observer = new IntersectionObserver(() => {
              clearTimeout(limit);
              observer.disconnect();
              resolve();
            });
            const limit = setTimeout(() => {
              observer.disconnect();
              reject(new Error(`the browser reported no view change in ${reportLimitMs}ms`));
            }, Number(reportLimitMs));
            observer.observe(document.documentElement);
          });
        const everyObserverReported = async () => {
          await viewReported();
          await viewReported();
        };
        const step = Math.max(1, window.innerHeight);
        let steps = 0;
        for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
          if (steps >= Number(stepLimit)) {
            throw new Error(
              `the page is still growing after ${steps} scroll steps of ${step}px: the walk would never reach its end`,
            );
          }
          window.scrollTo(0, y);
          steps += 1;
          await everyObserverReported();
        }
        const backAtTop = new Promise<void>((resolve) => {
          if (window.scrollY === 0) {
            resolve();
            return;
          }
          window.addEventListener('scroll', () => resolve(), { once: true });
          setTimeout(resolve, Number(frameWaitMs));
        });
        window.scrollTo(0, 0);
        await backAtTop;
        await nextFrame();
      },
      [FRAME_WAIT_MS, maxSteps, VIEW_REPORT_LIMIT_MS] as const,
    );
  } finally {
    await removeUnpaint();
  }
  await page.evaluate(
    async ([frameWaitMs, frames]) => {
      for (let frame = 0; frame < Number(frames); frame += 1) {
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
          setTimeout(resolve, Number(frameWaitMs));
        });
      }
    },
    [FRAME_WAIT_MS, SETTLE_FRAMES] as const,
  );
}

export function splitWords(
  page: Page,
  scope = 'body',
  allowedBreakAfter = ALLOWED_BREAK_AFTER,
): Promise<WordFinding[]> {
  return page.evaluate(
    ([root, skipped, allowedAfter, regions]) => {
      const found: WordFinding[] = [];
      const matches = document.querySelectorAll(String(root));
      const [scopeNode] = matches;
      if (matches.length !== Number(regions) || !scopeNode) {
        throw new Error(
          `${String(root)} matched ${matches.length} elements: the word check reads exactly ${Number(regions)} region`,
        );
      }
      let measured = 0;
      const labelOf = (node: Element) =>
        `${node.tagName.toLowerCase()}${node.className && typeof node.className === 'string' ? `.${node.className.trim().split(/\s+/).join('.')}` : ''}`;
      const walker = document.createTreeWalker(scopeNode, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const topOf = (text: Text, offset: number) => {
        range.setStart(text, offset);
        range.setEnd(text, offset + 1);
        return Math.round(range.getBoundingClientRect().top);
      };
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node as Text;
        const parent = text.parentElement;
        if (!parent || parent.closest(String(skipped))) continue;
        if (!parent.checkVisibility({ checkVisibilityCSS: true })) continue;
        for (const match of text.data.matchAll(/\S+/g)) {
          const word = match[0];
          if (word.includes('-')) continue;
          const start = match.index ?? 0;
          range.setStart(text, start);
          range.setEnd(text, start + word.length);
          const lines = new Set(
            [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)),
          );
          if (lines.size > 0) measured += 1;
          if (lines.size < 2) continue;
          const breaks: string[] = [];
          for (let i = 1; i < word.length; i += 1) {
            if (topOf(text, start + i) !== topOf(text, start + i - 1)) {
              breaks.push(word[i - 1] ?? '');
            }
          }
          const sensible = breaks.every((char) => String(allowedAfter).includes(char));
          if (!sensible) {
            found.push({ word, host: labelOf(parent), breaks: breaks.join('') });
          }
        }
      }
      if (measured === 0) {
        throw new Error(`${String(root)} holds no visible word to measure`);
      }
      return found;
    },
    [scope, SKIPPED_TAGS, allowedBreakAfter, REQUIRED_REGIONS] as const,
  );
}

export function lastLineOrphans(page: Page, scope: string): Promise<WordFinding[]> {
  return page.evaluate(
    ([root, skipped, maxChars, regions]) => {
      type Piece = { token: string; tops: number[] };
      const found: WordFinding[] = [];
      const matches = document.querySelectorAll(String(root));
      const [scopeNode] = matches;
      if (matches.length !== Number(regions) || !scopeNode) {
        throw new Error(
          `${String(root)} matched ${matches.length} elements: the orphan check reads exactly ${Number(regions)} region`,
        );
      }
      const labelOf = (node: Element) =>
        `${node.tagName.toLowerCase()}${node.className && typeof node.className === 'string' ? `.${node.className.trim().split(/\s+/).join('.')}` : ''}`;
      const blockOf = (node: Element): Element => {
        let current: Element | null = node;
        while (current && current !== scopeNode) {
          const display = getComputedStyle(current).display;
          if (!display.startsWith('inline') && display !== 'contents') return current;
          current = current.parentElement;
        }
        return scopeNode;
      };
      const blocks = new Map<Element, Piece[]>();
      const walker = document.createTreeWalker(scopeNode, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node as Text;
        const parent = text.parentElement;
        if (!parent || parent.closest(String(skipped))) continue;
        if (!parent.checkVisibility({ checkVisibilityCSS: true })) continue;
        const block = blockOf(parent);
        for (const match of text.data.matchAll(/[^ \t\n\r]+/g)) {
          const start = match.index ?? 0;
          range.setStart(text, start);
          range.setEnd(text, start + match[0].length);
          const tops = [...range.getClientRects()]
            .filter((rect) => rect.width > 0)
            .map((rect) => Math.round(rect.top));
          if (tops.length === 0) continue;
          const pieces = blocks.get(block) ?? [];
          pieces.push({ token: match[0], tops });
          blocks.set(block, pieces);
        }
      }
      if (blocks.size === 0) {
        throw new Error(`${String(root)} holds no visible word to measure`);
      }
      for (const [block, pieces] of blocks) {
        if (pieces.length < 2) continue;
        const lines = new Set(pieces.flatMap((piece) => piece.tops));
        if (lines.size < 2) continue;
        const lastLine = Math.max(...lines);
        const onLast = pieces.filter((piece) => piece.tops.includes(lastLine));
        const [only] = onLast;
        if (onLast.length === 1 && only && only.token.length <= Number(maxChars)) {
          found.push({ word: only.token, host: labelOf(block), breaks: '' });
        }
      }
      return found;
    },
    [scope, SKIPPED_TAGS, ORPHAN_MAX_CHARS, REQUIRED_REGIONS] as const,
  );
}
