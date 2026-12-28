import { expect, type Locator, type Page } from '@playwright/test';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';

const MIXER_ROUTE = '/';
const LINKS_ROUTE = '/links';
const MIXER_SECTION = '#sec-guitar';

export interface RingTarget {
  name: string;
  route: string;
  selector: string;
}

export const FOCUS_RING_TARGETS: RingTarget[] = [
  { name: 'fader', route: MIXER_ROUTE, selector: `${MIXER_SECTION} .fader-track` },
  { name: 'vu meter', route: MIXER_ROUTE, selector: `${MIXER_SECTION} .vu-meter` },
  { name: 'knob', route: MIXER_ROUTE, selector: `${MIXER_SECTION} .knob-container` },
  {
    name: 'rms toggle',
    route: MIXER_ROUTE,
    selector: `${MIXER_SECTION} .rms-buttons [aria-pressed="false"]`,
  },
  { name: 'brand link', route: MIXER_ROUTE, selector: '.brand-link' },
  { name: 'topbar view cv action', route: MIXER_ROUTE, selector: '.topbar-action-outline' },
  { name: 'topbar hire action', route: MIXER_ROUTE, selector: '.topbar-action-solid' },
  { name: 'links line', route: LINKS_ROUTE, selector: '.links-line' },
  { name: 'links footer link', route: LINKS_ROUTE, selector: '.links-footer-link' },
];

export async function focusByKeyboard(page: Page, target: Locator): Promise<void> {
  await scrollToCenter(target);
  await target.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
}
