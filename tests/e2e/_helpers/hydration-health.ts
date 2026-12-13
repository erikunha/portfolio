import { expect, type Page } from '@playwright/test';
import { COMMITTED_CONSTANTS, isCommittedToReact } from './hydration';
import { gotoSettled } from './streamed';

const HYDRATION_MISMATCH = /Minified React error #(?:418|423|425)\b|hydrat/i;
const COMMIT_TIMEOUT_MS = 15_000;

export function collectHydrationMismatches(page: Page): string[] {
  const mismatches: string[] = [];
  const record = (source: string, text: string) => {
    if (HYDRATION_MISMATCH.test(text)) mismatches.push(`${source}: ${text}`);
  };
  page.on('pageerror', (error) => record('pageerror', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') record('console', message.text());
  });
  return mismatches;
}

export async function expectHydratesCleanly(
  page: Page,
  path: string,
  controls: readonly string[],
  { timeoutMs = COMMIT_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<void> {
  const mismatches = collectHydrationMismatches(page);
  await gotoSettled(page, path);
  for (const selector of controls) {
    try {
      await page.waitForFunction(
        isCommittedToReact as (args: unknown) => boolean,
        [selector, ...COMMITTED_CONSTANTS],
        { timeout: timeoutMs },
      );
    } catch {
      const reported =
        mismatches.length > 0
          ? `React reported: ${mismatches.join('; ')}`
          : 'React reported no error, so the scripts did not run or did not reach this control';
      throw new Error(
        `${path}: ${selector} never committed to React within ${timeoutMs} ms. ${reported}`,
      );
    }
  }
  expect(
    mismatches,
    `${path}: React reported a hydration mismatch, so a server and client HTML mismatch made it re-render the page`,
  ).toEqual([]);
}
