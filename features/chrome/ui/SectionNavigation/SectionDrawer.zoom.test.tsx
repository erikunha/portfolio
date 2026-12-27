import { act, render } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installMatchMedia } from '@/tests/support/match-media';
import { DRAWER_ID, MENU_TRIGGER_CLASS } from './navigationIds';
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

function Reopen() {
  const { openDrawer } = useSectionNavigation();
  return (
    <button type="button" onClick={() => openDrawer(null)}>
      reopen
    </button>
  );
}

const panel = () => document.getElementById(DRAWER_ID) as HTMLDialogElement;

function deferredZoom() {
  let finish: () => void = () => undefined;
  growsFor(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  return () => act(async () => finish());
}

async function openMenu() {
  const view = render(
    <SectionNavigationProvider chrome={siteNavChrome(LOCALE)} locale={LOCALE}>
      <button type="button" className={MENU_TRIGGER_CLASS}>
        menu
      </button>
      <OpenOnMount />
      <Reopen />
      <section id="sec-projects" tabIndex={-1} />
      <SectionNavigation />
    </SectionNavigationProvider>,
  );
  await vi.waitFor(() => expect(animate).toHaveBeenCalled());
  return view;
}

const pressEscape = () =>
  act(() => {
    panel().dispatchEvent(new Event('cancel', { cancelable: true }));
  });

describe('closing the menu', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async () => new Response('<div class="wm-view"></div>'));
    installMatchMedia(false);
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    installIntersectionObserver({ supported: false });
    Element.prototype.animate = animate as unknown as typeof Element.prototype.animate;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100, 100),
    );
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    animate.mockReset();
    document.body.removeAttribute('data-motion');
    Reflect.deleteProperty(Element.prototype, 'animate');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('stays on screen, inert, until the window has grown into the page', async () => {
    const finish = deferredZoom();
    await openMenu();
    pressEscape();
    expect(panel().open).toBe(true);
    expect(panel().inert).toBe(true);
    expect(panel().hasAttribute('data-exiting')).toBe(true);

    await finish();

    expect(panel().open).toBe(false);
    expect(panel().inert).toBe(false);
    expect(panel().hasAttribute('data-exiting')).toBe(false);
  });

  it('keeps a menu reopened during the zoom open when the old zoom ends', async () => {
    const finishFirst = deferredZoom();
    const view = await openMenu();
    pressEscape();
    deferredZoom();
    await act(async () => view.getByRole('button', { name: 'reopen' }).click());

    await finishFirst();

    expect(panel().open).toBe(true);
    expect(panel().inert).toBe(false);
  });

  it('gives the page back its input when the zoom ends', async () => {
    const finish = deferredZoom();
    await openMenu();
    pressEscape();
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(false);

    await finish();

    expect(panel().inert).toBe(false);
    expect(panel().open).toBe(false);
  });

  it('takes the reader to the chosen section while the menu is still leaving', async () => {
    const finish = deferredZoom();
    const view = await openMenu();
    const target = document.getElementById('sec-projects') as HTMLElement;

    act(() => view.getByRole('link', { name: 'Projects' }).click());

    expect(target.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(target);
    await finish();
    expect(panel().open).toBe(false);
    expect(document.activeElement).toBe(target);
  });

  it('closes at once when it is removed during the zoom', async () => {
    const finish = deferredZoom();
    const view = await openMenu();
    pressEscape();
    const menu = panel();

    view.unmount();
    expect(menu.open).toBe(false);
    expect(menu.inert).toBe(false);

    await finish();
    expect(menu.open).toBe(false);
  });

  it('returns focus to the trigger when Escape starts the zoom, and leaves it there', async () => {
    const finish = deferredZoom();
    const view = await openMenu();
    const trigger = view.getByRole('button', { name: 'menu' });

    pressEscape();
    expect(panel().hasAttribute('data-exiting')).toBe(true);
    expect(document.activeElement).toBe(trigger);

    await finish();

    expect(document.activeElement).toBe(trigger);
  });
});
