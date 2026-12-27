import { expect, type Locator, type Page } from '@playwright/test';

export async function waitForSameReading(
  read: () => Promise<unknown>,
  gapMs: number,
  timeoutMs?: number,
): Promise<void> {
  let previous: string | undefined;
  await expect
    .poll(
      async () => {
        const current = JSON.stringify(await read());
        const same = current === previous;
        previous = current;
        return same;
      },
      {
        intervals: [gapMs],
        message: `two readings ${gapMs}ms apart agree`,
        ...(timeoutMs === undefined ? {} : { timeout: timeoutMs }),
      },
    )
    .toBe(true);
}

export function readPageLogAfterWindow<Entry>(
  page: Page,
  logName: string,
  windowMs: number,
): Promise<Entry[]> {
  return page.evaluate(
    ([name, ms]) =>
      new Promise<unknown[]>((resolve, reject) => {
        setTimeout(() => {
          const log = (window as unknown as Record<string, unknown>)[name as string];
          if (Array.isArray(log)) resolve([...log]);
          else reject(new Error(`the page recorder ${name} was never installed`));
        }, ms as number);
      }),
    [logName, windowMs] as const,
  ) as Promise<Entry[]>;
}

export function countMutationsInWindow(
  page: Page,
  selector: string,
  windowMs: number,
): Promise<number> {
  return page.evaluate(
    ([hostSelector, ms]) =>
      new Promise<number>((resolve, reject) => {
        const host = document.querySelector(hostSelector as string);
        if (!host) {
          reject(new Error(`no element matches ${hostSelector}`));
          return;
        }
        let count = 0;
        const observer = new MutationObserver((records) => {
          count += records.length;
        });
        observer.observe(host, { childList: true, characterData: true, subtree: true });
        setTimeout(() => {
          count += observer.takeRecords().length;
          observer.disconnect();
          resolve(count);
        }, ms as number);
      }),
    [selector, windowMs] as const,
  );
}

export function scrollOffsetsInWindow(page: Page, windowMs: number): Promise<number[]> {
  return page.evaluate(
    (ms) =>
      new Promise<number[]>((resolve) => {
        const offsets = new Set([window.scrollY]);
        const record = () => offsets.add(window.scrollY);
        window.addEventListener('scroll', record);
        setTimeout(() => {
          window.removeEventListener('scroll', record);
          record();
          resolve([...offsets]);
        }, ms);
      }),
    windowMs,
  );
}

export function hoverHeldThroughWindow(target: Locator, windowMs: number): Promise<boolean> {
  return target.evaluate(
    (element, ms) =>
      new Promise<boolean>((resolve) => {
        let left = false;
        const leave = () => {
          left = true;
        };
        element.addEventListener('pointerleave', leave);
        setTimeout(() => {
          element.removeEventListener('pointerleave', leave);
          resolve(!left && element.matches(':hover'));
        }, ms);
      }),
    windowMs,
  );
}

export function countChangedCanvasSamplesInWindow(
  canvas: Locator,
  baseline: string,
  windowMs: number,
  sampleMs: number,
): Promise<number> {
  return canvas.evaluate(
    (element, [still, ms, every]) =>
      new Promise<number>((resolve) => {
        let changed = 0;
        const sample = () => {
          if ((element as HTMLCanvasElement).toDataURL() !== still) changed += 1;
        };
        const timer = setInterval(sample, every as number);
        setTimeout(() => {
          clearInterval(timer);
          sample();
          resolve(changed);
        }, ms as number);
      }),
    [baseline, windowMs, sampleMs] as const,
  );
}
