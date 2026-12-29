import { type ElementHandle, expect, type Locator, type Page } from '@playwright/test';
import { MOBILE_BREAKPOINT_PX } from '@/lib/dom/breakpoint';

const BOX_POLL_MS = 50;
const BOX_TIMEOUT_MS = 5_000;

const PHONE_LARGE_FROM_PX = 400;
const PHONE_WIDE_PX = 480;
const LAPTOP_PX = 1024;
const LAST_PX_BELOW = 1;

export const WIDTH = {
  PHONE_NARROW: 320,
  PHONE_SMALL: 340,
  PHONE_ANDROID: 360,
  PHONE_COMPACT: 375,
  PHONE: 390,
  BELOW_PHONE_LARGE: PHONE_LARGE_FROM_PX - LAST_PX_BELOW,
  PHONE_LARGE: PHONE_LARGE_FROM_PX,
  PHONE_ANDROID_LARGE: 412,
  PHONE_MAX: 430,
  PHONE_FIELD_REPORT: 443,
  BELOW_PHONE_WIDE: PHONE_WIDE_PX - LAST_PX_BELOW,
  PHONE_WIDE: PHONE_WIDE_PX,
  BAR_STEP_EDGE: 527,
  PHONE_LANDSCAPE: 540,
  TABLET_SMALL: 600,
  SMALL_PHONE_SIDEWAYS: 667,
  ZOOM_200_SMALL: 640,
  ZOOM_200: 720,
  BELOW_TABLET: MOBILE_BREAKPOINT_PX - LAST_PX_BELOW,
  TABLET: MOBILE_BREAKPOINT_PX,
  A4_PRINT: 794,
  TABLET_MID: 800,
  PHONE_SIDEWAYS: 812,
  TABLET_LARGE: 820,
  TABLET_PRO: 834,
  LAPTOP_COMPACT: 900,
  BELOW_LAPTOP: LAPTOP_PX - LAST_PX_BELOW,
  LAPTOP: LAPTOP_PX,
  LAPTOP_NARROW: 1038,
  LAPTOP_MID: 1100,
  LAPTOP_WIDE: 1120,
  DESKTOP: 1280,
  DESKTOP_WIDE: 1440,
  LAPTOP_14_INCH: 1512,
  DESKTOP_LARGE: 1536,
  DESKTOP_XL: 1600,
  LAPTOP_16_INCH: 1728,
  DESKTOP_FULL_HD: 1920,
} as const;

export const CORE_WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE, WIDTH.TABLET, WIDTH.DESKTOP] as const;

export const CORE_COMPACT_WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_COMPACT,
  WIDTH.TABLET,
  WIDTH.DESKTOP,
] as const;

export const CORE_LAPTOP_WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE,
  WIDTH.TABLET,
  WIDTH.LAPTOP,
  WIDTH.DESKTOP,
] as const;

export const FULL_SWEEP_WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_COMPACT,
  WIDTH.PHONE,
  WIDTH.TABLET,
  WIDTH.LAPTOP,
  WIDTH.DESKTOP,
] as const;

export const PHONE_TO_TABLET_WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_COMPACT,
  WIDTH.TABLET,
] as const;

export const PHONE_RANGE_WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_ANDROID,
  WIDTH.PHONE_COMPACT,
  WIDTH.PHONE,
  WIDTH.PHONE_MAX,
] as const;

export const BREAKPOINT_EDGE_WIDTHS = [
  WIDTH.PHONE_COMPACT,
  WIDTH.BELOW_TABLET,
  WIDTH.TABLET,
  WIDTH.DESKTOP,
] as const;

export const NARROW_PHONE_WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE_COMPACT] as const;

export const PHONE_PAIR_WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE] as const;

export const RESERVED_BAND_WIDTHS = [
  WIDTH.PHONE_NARROW,
  325,
  327,
  332,
  343,
  360,
  379,
  WIDTH.PHONE,
  392,
  442,
  454,
  501,
  511,
  512,
  530,
  540,
  639,
  640,
  767,
  WIDTH.TABLET,
  820,
  899,
  900,
  1023,
  1024,
  1038,
  1066,
  1078,
  1126,
  1138,
  1279,
  WIDTH.DESKTOP,
  1440,
] as const;

export const VIEWPORTS = {
  PHONE_NARROW: { width: WIDTH.PHONE_NARROW, height: 640 },
  PHONE: { width: WIDTH.PHONE, height: 844 },
  BAR_STEP_EDGE: { width: WIDTH.BAR_STEP_EDGE, height: 639 },
  TABLET: { width: WIDTH.TABLET, height: 1024 },
  DESKTOP: { width: WIDTH.DESKTOP, height: 720 },
  A4_PRINT: { width: WIDTH.A4_PRINT, height: 1123 },
  ZOOM_200_SMALL: { width: WIDTH.ZOOM_200_SMALL, height: 400 },
  ZOOM_200: { width: WIDTH.ZOOM_200, height: 450 },
  LAPTOP_14_INCH: { width: WIDTH.LAPTOP_14_INCH, height: 850 },
  LAPTOP_16_INCH: { width: WIDTH.LAPTOP_16_INCH, height: 913 },
} as const;

const OFFENDER_LIMIT = 5;

export function horizontalOverflow(page: Page, tolerancePx = 0): Promise<string[]> {
  return page.evaluate(
    ([tolerance, limit]) => {
      const html = document.documentElement;
      const roots: Element[] = [html, document.body];
      const describe = (element: Element) =>
        [
          element.localName,
          element.id ? `#${element.id}` : '',
          ...[...element.classList].map((name) => `.${name}`),
        ].join('');
      const contains = (style: CSSStyleDeclaration) =>
        [
          style.transform,
          style.translate,
          style.rotate,
          style.scale,
          style.filter,
          style.perspective,
          style.backdropFilter,
        ].some((value) => value !== undefined && value !== '' && value !== 'none') ||
        /transform|translate|rotate|scale|filter|perspective/.test(style.willChange) ||
        /paint|layout|strict|content/.test(style.contain) ||
        style.contentVisibility === 'auto';
      const clips = (style: CSSStyleDeclaration) =>
        style.overflowX !== 'visible' ||
        /paint|strict|content/.test(style.contain) ||
        style.contentVisibility === 'auto';
      const shownRight = (element: Element, right: number) => {
        let position = getComputedStyle(element).position;
        let shown = right;
        let parent = element.parentElement;
        while (parent && !roots.includes(parent)) {
          const style = getComputedStyle(parent);
          const skipped =
            !contains(style) &&
            (position === 'fixed' || (position === 'absolute' && style.position === 'static'));
          if (!skipped) {
            if (clips(style)) shown = Math.min(shown, parent.getBoundingClientRect().right);
            position = style.position;
          }
          parent = parent.parentElement;
        }
        return position === 'fixed' ? 0 : shown;
      };
      const reach = (element: Element) => {
        if (element.getClientRects().length === 0) return 0;
        const box = element.getBoundingClientRect();
        const textRights = [...element.childNodes]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .flatMap((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return [...range.getClientRects()].map((rect) => rect.right);
          });
        const own = clips(getComputedStyle(element))
          ? box.right
          : Math.max(box.right, ...textRights);
        return shownRight(element, own);
      };
      const rootStyles = [html, document.body].map((root) => ({
        root,
        bare: !root.hasAttribute('style'),
        value: root.style.getPropertyValue('overflow-x'),
        priority: root.style.getPropertyPriority('overflow-x'),
      }));
      try {
        for (const { root } of rootStyles) {
          root.style.setProperty('overflow-x', 'visible', 'important');
        }
        const width = html.clientWidth;
        const excess = html.scrollWidth - width;
        if (excess <= tolerance) return [];
        const widest = [...document.body.querySelectorAll('*')]
          .map((element) => ({ element, right: reach(element) }))
          .filter(({ right }) => right > width + tolerance)
          .sort((a, b) => b.right - a.right)
          .slice(0, limit)
          .map(({ element, right }) => {
            const parent = element.parentElement ? describe(element.parentElement) : '';
            return `${parent} > ${describe(element)} right=${Math.round(right)}`;
          });
        return [`the page scrolls ${excess}px past its ${width}px width`, ...widest];
      } finally {
        for (const { root, bare, value, priority } of rootStyles) {
          root.style.setProperty('overflow-x', value, priority);
          if (bare) root.removeAttribute('style');
        }
      }
    },
    [tolerancePx, OFFENDER_LIMIT] as const,
  );
}

export function heightOf(page: Page, selector: string): Promise<number> {
  return page
    .locator(selector)
    .first()
    .evaluate((node) => node.getBoundingClientRect().height);
}

export type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

export async function boxOf(
  locator: Locator,
  name: string,
  timeout = BOX_TIMEOUT_MS,
): Promise<Box> {
  let box: Box | null = null;
  await expect
    .poll(
      async () => {
        box = await locator.boundingBox();
        return box !== null;
      },
      { message: `${name} must have a layout box`, intervals: [BOX_POLL_MS], timeout },
    )
    .toBe(true);
  if (box === null) throw new Error(`${name} has no layout box`);
  return box;
}

export const FRAME_DEADLINE_MS = 10_000;
const DEFAULT_SETTLE_FRAMES = 2;

export function settleFrames(
  page: Page,
  frames = DEFAULT_SETTLE_FRAMES,
  waitName = 'settleFrames',
): Promise<void> {
  return page.evaluate(
    ([count, name, deadlineMs]) =>
      new Promise<void>((resolve, reject) => {
        const deadline = setTimeout(() => {
          reject(
            new Error(`${name}: ${count} animation frame(s) did not arrive within ${deadlineMs}ms`),
          );
        }, deadlineMs);
        const tick = (remaining: number) =>
          requestAnimationFrame(() => {
            if (remaining > 1) {
              tick(remaining - 1);
              return;
            }
            clearTimeout(deadline);
            resolve();
          });
        tick(count);
      }),
    [frames, waitName, FRAME_DEADLINE_MS] as const,
  );
}

export function visibleGreenPixels(
  page: Page,
  selector: string,
  green: number,
  edge: number,
  previous?: ElementHandle,
): Promise<number> {
  return page.evaluate(
    async ({ selector, green, previous, edge, deadline }) => {
      const source = document.querySelector<HTMLCanvasElement>(selector);
      if (!source || source === previous || !source.hasAttribute('width')) return 0;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('No canvas frame arrived')), deadline);
        requestAnimationFrame(() => {
          clearTimeout(timer);
          resolve();
        });
      });
      if (!source.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return 0;
      const { top, left } = source.getBoundingClientRect();
      const { clientWidth: width, clientHeight: height } = source;
      const fade = Math.ceil(height * edge);
      const x = Math.max(0, Math.ceil(-left));
      const y = Math.max(fade, Math.ceil(-top));
      const across = Math.min(width, Math.floor(innerWidth - left)) - x;
      const down = Math.min(height - fade, Math.floor(innerHeight - top)) - y;
      if (across <= 0 || down <= 0) return 0;
      const sheet = new OffscreenCanvas(across, down).getContext('2d');
      if (!sheet) throw new Error('Cannot read the canvas frame');
      sheet.drawImage(source, -x, -y, width, height);
      const { data } = sheet.getImageData(0, 0, across, down);
      let lit = 0;
      for (let index = 1; index < data.length; index += 4) if ((data[index] ?? 0) > green) lit++;
      return lit;
    },
    {
      selector,
      green,
      previous,
      edge,
      deadline: FRAME_DEADLINE_MS,
    },
  );
}

const STABLE_FRAMES = 10;
const STABLE_TIMEOUT_MS = 20_000;

type Reading = 'top' | 'href';

function waitForStableReading(page: Page, selector: string, reading: Reading): Promise<void> {
  return page.evaluate(
    ([target, kind, frames, timeout, frameDeadlineMs]) =>
      new Promise<void>((resolve, reject) => {
        const deadline = performance.now() + Number(timeout);
        const read = () => {
          const node = [...document.querySelectorAll(String(target))].find(
            (candidate) => candidate.getClientRects().length > 0,
          );
          if (!node) return null;
          return kind === 'top'
            ? Math.round(node.getBoundingClientRect().top)
            : node.getAttribute('href');
        };
        let last = read();
        let steady = 0;
        let watchdog: ReturnType<typeof setTimeout>;
        const nextStep = () => {
          watchdog = setTimeout(() => {
            reject(
              new Error(
                `stable ${kind} of ${target}: no animation frame arrived within ${frameDeadlineMs}ms`,
              ),
            );
          }, Number(frameDeadlineMs));
          requestAnimationFrame(step);
        };
        const step = () => {
          clearTimeout(watchdog);
          const now = read();
          steady = now === last && now !== null ? steady + 1 : 0;
          last = now;
          if (steady >= Number(frames)) resolve();
          else if (performance.now() > deadline) reject(new Error(`${target} kept changing`));
          else nextStep();
        };
        nextStep();
      }),
    [selector, reading, STABLE_FRAMES, STABLE_TIMEOUT_MS, FRAME_DEADLINE_MS] as const,
  );
}

const FOCUS_READ_FRAMES = 2;

export function waitForFocusedToSettle(page: Page): Promise<void> {
  return page.evaluate(
    ([frames, timeoutMs, frameDeadlineMs]) =>
      new Promise<void>((resolve, reject) => {
        const node = document.activeElement as Element;
        const position = () => {
          const { x, y } = node.getBoundingClientRect();
          return `${x},${y}`;
        };
        const animating = () =>
          node
            .getAnimations()
            .some(
              (animation) =>
                animation.playState === 'running' &&
                animation.effect?.getTiming().iterations !== Number.POSITIVE_INFINITY,
            );
        const deadline = performance.now() + timeoutMs;
        let previous = position();
        let remaining = frames;
        let watchdog: ReturnType<typeof setTimeout>;
        const nextStep = () => {
          watchdog = setTimeout(() => {
            reject(
              new Error(
                `the focused element: no animation frame arrived within ${frameDeadlineMs}ms`,
              ),
            );
          }, frameDeadlineMs);
          requestAnimationFrame(step);
        };
        const step = () => {
          clearTimeout(watchdog);
          remaining -= 1;
          if (remaining > 0) {
            nextStep();
            return;
          }
          const current = position();
          if (!animating() && current === previous) resolve();
          else if (performance.now() > deadline)
            reject(new Error('the focused element kept moving'));
          else {
            previous = current;
            remaining = frames;
            nextStep();
          }
        };
        nextStep();
      }),
    [FOCUS_READ_FRAMES, STABLE_TIMEOUT_MS, FRAME_DEADLINE_MS] as const,
  );
}

export function waitForStablePosition(page: Page, selector: string): Promise<void> {
  return waitForStableReading(page, selector, 'top');
}

export function waitForStableHref(page: Page, selector: string): Promise<void> {
  return waitForStableReading(page, selector, 'href');
}

const STABILITY_WINDOW_MS = 500;
const STABILITY_TIMEOUT_MS = 15_000;
const STABILITY_POLL_MS = 50;

export async function expectStableFor<T>(
  read: () => Promise<T>,
  windowMs = STABILITY_WINDOW_MS,
): Promise<void> {
  let last: T | undefined;
  let since = Date.now();
  await expect
    .poll(
      async () => {
        const now = await read();
        if (!Object.is(now, last) && JSON.stringify(now) !== JSON.stringify(last)) {
          last = now;
          since = Date.now();
        }
        return Date.now() - since >= windowMs;
      },
      { timeout: STABILITY_TIMEOUT_MS, intervals: [STABILITY_POLL_MS] },
    )
    .toBe(true);
}
