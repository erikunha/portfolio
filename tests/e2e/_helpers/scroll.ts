import type { Locator } from '@playwright/test';

export async function scrollToCenter(target: Locator): Promise<void> {
  await target.evaluate((node) =>
    node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
  );
}
