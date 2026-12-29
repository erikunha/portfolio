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

const fades = vi.fn<() => { finished: Promise<void> }[]>();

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

function deferredFade() {
  let finish: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  fades.mockReturnValue([{ finished }]);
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
  await vi.waitFor(() => expect(panel().open).toBe(true));
  return view;
}

const pressEscape = () =>
  act(() => {
    panel().dispatchEvent(new Event('cancel', { cancelable: true }));
  });

describe('closing the menu', () => {
  beforeEach(() => {
    installMatchMedia(false);
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    installIntersectionObserver({ supported: false });
    fades.mockReturnValue([]);
    Element.prototype.getAnimations = fades as unknown as typeof Element.prototype.getAnimations;
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    fades.mockReset();
    Reflect.deleteProperty(Element.prototype, 'getAnimations');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('closes at once when nothing fades', async () => {
    await openMenu();
    pressEscape();
    expect(panel().hasAttribute('data-exiting')).toBe(false);
    expect(panel().inert).toBe(false);
    expect(panel().open).toBe(false);
  });

  it('stays on screen, inert, until it has faded', async () => {
    const finish = deferredFade();
    await openMenu();
    pressEscape();
    expect(panel().inert).toBe(true);
    expect(panel().hasAttribute('data-exiting')).toBe(true);

    await finish();

    expect(panel().open).toBe(false);
    expect(panel().inert).toBe(false);
    expect(panel().hasAttribute('data-exiting')).toBe(false);
  });

  it('keeps a menu reopened during the fade open when the old fade ends', async () => {
    const finishFirst = deferredFade();
    const view = await openMenu();
    pressEscape();
    deferredFade();
    await act(async () => view.getByRole('button', { name: 'reopen' }).click());
    expect(panel().hasAttribute('data-exiting')).toBe(false);
    expect(panel().inert).toBe(false);

    await finishFirst();

    expect(panel().open).toBe(true);
    expect(panel().inert).toBe(false);
  });

  it('gives the page back its input when the fade ends', async () => {
    const finish = deferredFade();
    await openMenu();
    pressEscape();
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(false);

    await finish();

    expect(panel().inert).toBe(false);
    expect(panel().open).toBe(false);
  });

  it('takes the reader to the chosen section while the menu is still leaving', async () => {
    const finish = deferredFade();
    const view = await openMenu();
    const target = document.getElementById('sec-projects') as HTMLElement;

    act(() => view.getByRole('link', { name: 'Projects' }).click());

    expect(target.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(target);
    await finish();
    expect(panel().open).toBe(false);
    expect(document.activeElement).toBe(target);
  });

  it('closes at once when it is removed during the fade', async () => {
    const finish = deferredFade();
    const view = await openMenu();
    pressEscape();
    const menu = panel();

    view.unmount();
    expect(menu.open).toBe(false);
    expect(menu.inert).toBe(false);

    await finish();
    expect(menu.open).toBe(false);
  });

  it('returns focus to the trigger when Escape starts the fade, and leaves it there', async () => {
    const finish = deferredFade();
    const view = await openMenu();
    const trigger = view.getByRole('button', { name: 'menu' });

    pressEscape();
    expect(panel().hasAttribute('data-exiting')).toBe(true);
    expect(document.activeElement).toBe(trigger);

    await finish();

    expect(document.activeElement).toBe(trigger);
  });
});
