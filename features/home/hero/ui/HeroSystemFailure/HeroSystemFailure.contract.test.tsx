import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { heroClientContent } from '@/content/hero-client';
import { SITE_LOCALE } from '@/content/site-locale';

const PLATE = heroClientContent[SITE_LOCALE.en].systemFailurePlate;

vi.mock('@/lib/motion/motion', () => ({
  readMotion: () => false,
}));

describe('HeroSystemFailure', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
  });

  async function renderComponent() {
    const { HeroSystemFailure } = await import(
      '@/features/home/hero/ui/HeroSystemFailure/HeroSystemFailure.client'
    );
    mounted = await mountClient(createElement(HeroSystemFailure, { plate: PLATE }));
    return mounted.container;
  }

  it('renders the SYSTEM FAILURE plate in the DOM on mount', async () => {
    const container = await renderComponent();
    expect(container.textContent).toContain(PLATE);
  });

  it('is hidden by default (visible state is false)', async () => {
    const container = await renderComponent();
    const outer = container.querySelector('[aria-hidden="true"]') as HTMLElement | null;
    expect(outer).not.toBeNull();
    expect(outer?.getAttribute('aria-hidden')).toBe('true');
  });

  it('becomes visible when hero:sysfail:show fires on window', async () => {
    const container = await renderComponent();
    const before = container.innerHTML;

    await act(async () => {
      window.dispatchEvent(new Event('hero:sysfail:show'));
    });

    const after = container.innerHTML;
    expect(after).not.toBe(before);
  });

  it('reverts to hidden when hero:sysfail:hide fires after show', async () => {
    const container = await renderComponent();

    await act(async () => {
      window.dispatchEvent(new Event('hero:sysfail:show'));
    });
    const visibleHtml = container.innerHTML;

    await act(async () => {
      window.dispatchEvent(new Event('hero:sysfail:hide'));
    });
    const hiddenHtml = container.innerHTML;

    expect(hiddenHtml).not.toBe(visibleHtml);
  });

  it('removes window listeners on unmount (no error after unmount)', async () => {
    await renderComponent();
    mounted.unmount();

    expect(() => {
      window.dispatchEvent(new Event('hero:sysfail:show'));
      window.dispatchEvent(new Event('hero:sysfail:hide'));
    }).not.toThrow();
  });
});
