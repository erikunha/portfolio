import { stripVolatileChrome } from '@/tests/e2e/_helpers/mask-volatile';
import { snapshotLocator } from '@/tests/e2e/_helpers/snapshot';
import { expect, test } from '@/tests/e2e/_helpers/test';

test.describe('design-system components (visual baselines)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/design-system/components');
    expect(res.status(), 'the components route must be served').toBe(200);
  });

  test('Button variants', async ({ page }) => {
    await page.goto('/design-system/components#button');
    await stripVolatileChrome(page);
    await snapshotLocator(page, page.locator('#button'), 'button-variants.png');
  });

  test('Field states', async ({ page }) => {
    await page.goto('/design-system/components#field');
    await stripVolatileChrome(page);
    await snapshotLocator(page, page.locator('#field'), 'field-states.png');
  });

  test('Badge variants', async ({ page }) => {
    await page.goto('/design-system/components#badge');
    await stripVolatileChrome(page);
    await snapshotLocator(page, page.locator('#badge'), 'badge-variants.png');
  });

  test('TerminalPanel variants', async ({ page }) => {
    await page.goto('/design-system/components#terminal-panel');
    await stripVolatileChrome(page);
    await snapshotLocator(page, page.locator('#terminal-panel'), 'terminal-panel-variants.png');
  });

  test('StatTile variants', async ({ page }) => {
    await page.goto('/design-system/components#stat-tile');
    await stripVolatileChrome(page);
    await snapshotLocator(page, page.locator('#stat-tile'), 'stat-tile-variants.png');
  });

  test('CmdLine variants', async ({ page }) => {
    await page.goto('/design-system/components#cmd-line');
    await stripVolatileChrome(page);
    await snapshotLocator(page, page.locator('#cmd-line'), 'cmd-line-variants.png');
  });

  test('KbdKey variants', async ({ page }) => {
    await page.goto('/design-system/components#kbd-key');
    await stripVolatileChrome(page);
    await snapshotLocator(page, page.locator('#kbd-key'), 'kbd-key-variants.png');
  });

  test('CopyButton variants', async ({ page }) => {
    await page.goto('/design-system/components#copybutton');
    await stripVolatileChrome(page);
    await snapshotLocator(page, page.locator('#copybutton'), 'copybutton-variants.png');
  });

  test('Panel variants', async ({ page }) => {
    await page.goto('/design-system/components#panel');
    await stripVolatileChrome(page);
    await snapshotLocator(page, page.locator('#panel'), 'panel-variants.png');
  });
});
