import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountClient } from '@/__tests__/helpers/render';
import { heroClientContent } from '@/content/hero-client';
import { SITE_LOCALE } from '@/content/site-locale';
import { MOBILE_QUERY } from '@/lib/dom/media-queries';
import { installMatchMedia } from '@/tests/support/match-media';
import { HeroBootAnimation } from './HeroBootAnimation.client';

vi.mock('@/lib/motion/motion', () => ({
  readMotion: vi.fn(() => true),
}));

const copy = heroClientContent[SITE_LOCALE.en];
const DESKTOP_HOST = '.hero-boot-desktop';
const MOBILE_HOST = '.hero-boot-mobile';
const COMMAND_SELECTOR = '.hero-boot-cmd';
const BOOT_LINE_SELECTOR = '[data-testid="boot-line"]';
const SLOT_SELECTOR = '[data-boot-slot]';
const SETTLE_MS = 8000;
const PRERENDERING_CHANGE = 'prerenderingchange';

function setPrerendering(value: boolean) {
  Object.defineProperty(document, 'prerendering', { configurable: true, get: () => value });
}

async function activate() {
  await act(async () => {
    setPrerendering(false);
    document.dispatchEvent(new Event(PRERENDERING_CHANGE));
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('hero boot while the page is prerendered', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setPrerendering(true);
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'prerendering');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the desktop boot unstarted until activation, then types it', async () => {
    installMatchMedia({ [MOBILE_QUERY]: false });
    const mounted = await mountClient(<HeroBootAnimation variant="desktop" copy={copy} />);
    const host = mounted.container.querySelector(DESKTOP_HOST);

    await advance(SETTLE_MS);
    expect(
      host?.querySelectorAll(BOOT_LINE_SELECTOR),
      'no boot line before activation',
    ).toHaveLength(0);
    expect(host?.querySelectorAll(SLOT_SELECTOR).length, 'the reserved slots stay').toBeGreaterThan(
      0,
    );
    expect(vi.getTimerCount(), 'no boot timer is armed while unseen').toBe(0);

    await activate();
    await advance(SETTLE_MS);
    expect(host?.querySelector(COMMAND_SELECTOR)?.textContent).toBe(copy.bootCommand);
    expect(host?.querySelectorAll(SLOT_SELECTOR)).toHaveLength(0);

    mounted.unmount();
  });

  it('does not start the desktop boot when the viewport widens before activation', async () => {
    const viewport = installMatchMedia({ [MOBILE_QUERY]: true });
    const mounted = await mountClient(<HeroBootAnimation variant="desktop" copy={copy} />);
    const host = mounted.container.querySelector(DESKTOP_HOST);

    await act(async () => {
      viewport.emit(MOBILE_QUERY, false);
    });
    await advance(SETTLE_MS);
    expect(host?.querySelectorAll(BOOT_LINE_SELECTOR)).toHaveLength(0);

    await activate();
    await advance(SETTLE_MS);
    expect(host?.querySelector(COMMAND_SELECTOR)?.textContent).toBe(copy.bootCommand);

    mounted.unmount();
  });

  it('keeps the mobile boot unstarted until activation, then types it', async () => {
    installMatchMedia({ [MOBILE_QUERY]: true });
    const mounted = await mountClient(<HeroBootAnimation variant="mobile" copy={copy} />);
    const host = mounted.container.querySelector(MOBILE_HOST);
    const command = host?.querySelector(COMMAND_SELECTOR);

    await advance(SETTLE_MS);
    expect(command?.textContent, 'no command typed before activation').toBe('');
    expect(vi.getTimerCount(), 'no boot timer is armed while unseen').toBe(0);

    await activate();
    await advance(SETTLE_MS);
    expect(command?.textContent).toBe(copy.bootCommand);

    mounted.unmount();
  });

  it('does not start the mobile boot when the viewport narrows before activation', async () => {
    const viewport = installMatchMedia({ [MOBILE_QUERY]: false });
    const mounted = await mountClient(<HeroBootAnimation variant="mobile" copy={copy} />);
    const command = mounted.container.querySelector(MOBILE_HOST)?.querySelector(COMMAND_SELECTOR);

    await act(async () => {
      viewport.emit(MOBILE_QUERY, true);
    });
    await advance(SETTLE_MS);
    expect(command?.textContent).toBe('');
    expect(vi.getTimerCount()).toBe(0);

    await activate();
    await advance(SETTLE_MS);
    expect(command?.textContent).toBe(copy.bootCommand);

    mounted.unmount();
  });

  it.each([
    { variant: 'desktop', isMobile: false },
    { variant: 'mobile', isMobile: true },
  ] as const)(
    'starts nothing when the $variant page is torn down before activation',
    async ({ variant, isMobile }) => {
      installMatchMedia({ [MOBILE_QUERY]: isMobile });
      const mounted = await mountClient(<HeroBootAnimation variant={variant} copy={copy} />);
      mounted.unmount();

      await activate();
      await advance(SETTLE_MS);
      expect(vi.getTimerCount()).toBe(0);
    },
  );
});

describe('hero boot on an ordinary load', () => {
  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts at mount with no prerender state to wait for', async () => {
    installMatchMedia({ [MOBILE_QUERY]: false });
    const mounted = await mountClient(<HeroBootAnimation variant="desktop" copy={copy} />);
    await advance(SETTLE_MS);
    expect(mounted.container.querySelector(COMMAND_SELECTOR)?.textContent).toBe(copy.bootCommand);
    mounted.unmount();
  });
});
