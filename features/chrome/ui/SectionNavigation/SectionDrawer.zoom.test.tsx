import { act, render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installMatchMedia } from '@/tests/support/match-media';
import { DRAWER_ID } from './navigationIds';
import { SectionNavigation } from './SectionDrawer.client';
import {
  SectionNavigationProvider,
  useSectionNavigation,
} from './SectionNavigationProvider.client';

const animate = vi.fn();

vi.unmock('@/features/chrome/ui/SectionMenu/follow');
const growsFor = (finished: Promise<void>) => animate.mockReturnValue({ finished });

const LOCALE = SITE_LOCALE.en;

function OpenOnMount() {
  const { openDrawer } = useSectionNavigation();
  useEffect(() => openDrawer(null), [openDrawer]);
  return null;
}

const panel = () => document.getElementById(DRAWER_ID) as HTMLDialogElement;

async function openThenEscape() {
  render(
    <SectionNavigationProvider chrome={siteNavChrome(LOCALE)} locale={LOCALE}>
      <OpenOnMount />
      <SectionNavigation />
    </SectionNavigationProvider>,
  );
  await vi.waitFor(() => expect(animate).toHaveBeenCalled());
  act(() => {
    panel().dispatchEvent(new Event('cancel', { cancelable: true }));
  });
}

describe('closing the menu', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async () => new Response('<div class="wm-view"></div>'));
    installMatchMedia(false);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    installIntersectionObserver({ supported: false });
    Element.prototype.animate = animate as unknown as typeof Element.prototype.animate;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100, 100),
    );
  });

  afterEach(() => {
    animate.mockReset();
    document.body.removeAttribute('data-motion');
    Reflect.deleteProperty(Element.prototype, 'animate');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('stays on screen, inert, until the window has grown into the page', async () => {
    let finish: () => void = () => undefined;
    growsFor(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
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
