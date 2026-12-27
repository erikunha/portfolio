import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installMatchMedia } from '@/tests/support/match-media';
import { setupUser } from '@/tests/support/user';
import { DRAWER_ID } from './navigationIds';
import { SectionNavigation } from './SectionDrawer.client';
import {
  SectionNavigationProvider,
  useSectionNavigation,
} from './SectionNavigationProvider.client';

const zoom = vi.hoisted(() => ({
  leaving: undefined as Promise<void> | undefined,
  follow: vi.fn(),
  stop: vi.fn(),
}));

vi.mock('@/features/chrome/ui/SectionMenu/follow', () => ({
  fill: async () => undefined,
  follow: () => {
    zoom.follow();
    return { leave: () => zoom.leaving, stop: zoom.stop };
  },
}));

const LOCALE = SITE_LOCALE.en;

function Trigger() {
  const { openDrawer } = useSectionNavigation();
  return (
    <button type="button" onClick={(event) => openDrawer(event.currentTarget)}>
      open
    </button>
  );
}

const panel = () => document.getElementById(DRAWER_ID) as HTMLDialogElement;

async function openThenEscape() {
  const user = setupUser();
  render(
    <SectionNavigationProvider chrome={siteNavChrome(LOCALE)} locale={LOCALE}>
      <Trigger />
      <SectionNavigation />
    </SectionNavigationProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'open' }));
  await vi.waitFor(() => expect(zoom.follow).toHaveBeenCalled());
  act(() => {
    panel().dispatchEvent(new Event('cancel', { cancelable: true }));
  });
}

describe('closing the menu', () => {
  beforeEach(() => {
    installMatchMedia(false);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    installIntersectionObserver({ supported: false });
  });

  afterEach(() => {
    zoom.follow.mockClear();
    zoom.stop.mockClear();
    vi.unstubAllGlobals();
  });

  it('closes at once when the window has nothing to grow into', async () => {
    zoom.leaving = undefined;
    await openThenEscape();
    expect(panel().open).toBe(false);
    expect(zoom.stop).toHaveBeenCalled();
  });

  it('stays on screen, inert, until the window has grown into the page', async () => {
    let finish: () => void = () => undefined;
    zoom.leaving = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await openThenEscape();
    expect(panel().open).toBe(true);
    expect(panel().inert).toBe(true);
    expect(panel().hasAttribute('data-exiting')).toBe(true);

    await act(async () => finish());

    expect(panel().open).toBe(false);
    expect(panel().inert).toBe(false);
    expect(panel().hasAttribute('data-exiting')).toBe(false);
  });
});
