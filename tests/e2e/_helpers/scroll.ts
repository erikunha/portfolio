import { expect, type Locator } from '@playwright/test';

const SHOWN_TIMEOUT_MS = 20_000;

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
}
