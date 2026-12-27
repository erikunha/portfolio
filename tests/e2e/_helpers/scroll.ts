import { expect, type Locator } from '@playwright/test';

const SHOWN_TIMEOUT_MS = 20_000;
const STILL_POLL_MS = 100;

export async function scrollToCenter(
  target: Locator,
  { timeoutMs = SHOWN_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<void> {
  await expect(target, `${target} must be shown before the page scrolls to it`).toBeVisible({
    timeout: timeoutMs,
  });
  await target.evaluate((node) =>
    node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
  );
  let previous = '';
  await expect
    .poll(
      async () => {
        const box = JSON.stringify(await target.boundingBox());
        const still = box === previous;
        previous = box;
        return still;
      },
      {
        message: `${target} must hold still after the page scrolled to it`,
        timeout: timeoutMs,
        intervals: [STILL_POLL_MS],
      },
    )
    .toBe(true);
}
