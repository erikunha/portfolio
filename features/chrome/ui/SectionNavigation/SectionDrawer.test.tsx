import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { SECTION_REGISTRY } from '@/content/section-registry';
import { SITE_LOCALE } from '@/content/site-locale';
import { SectionMenuBody } from '@/features/chrome/ui/SectionMenu/SectionMenuBody';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installMatchMedia, type MatchMediaStub } from '@/tests/support/match-media';
import { setupUser } from '@/tests/support/user';
import { DRAWER_ID } from './navigationIds';
import { SectionNavigation } from './SectionDrawer.client';
import {
  SectionNavigationProvider,
  useSectionNavigation,
} from './SectionNavigationProvider.client';

const LOCALE = SITE_LOCALE.en;
const SCROLL_LOCK = 'data-scroll-locked';
const PROJECTS = 'sec-projects';

function Trigger() {
  const { openDrawer } = useSectionNavigation();
  return (
    <button type="button" onClick={(event) => openDrawer(event.currentTarget)}>
      open
    </button>
  );
}

function Page() {
  return (
    <SectionNavigationProvider chrome={siteNavChrome(LOCALE)} locale={LOCALE}>
      <Trigger />
      <SectionNavigation body={<SectionMenuBody locale={LOCALE} />} />
      <main id="main-content" tabIndex={-1}>
        {SECTION_REGISTRY.map(({ id }) => (
          <section key={id} id={id} tabIndex={-1} />
        ))}
      </main>
    </SectionNavigationProvider>
  );
}

const panel = () => document.getElementById(DRAWER_ID) as HTMLElement;
const root = () => document.documentElement;

describe('SectionNavigation drawer', () => {
  let media: MatchMediaStub;
  let scrollIntoView: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    media = installMatchMedia(false);
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView =
      scrollIntoView as unknown as typeof Element.prototype.scrollIntoView;
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    installIntersectionObserver({ supported: false });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.body.dataset.motion;
  });

  async function open(user = setupUser()) {
    const trigger = screen.getByRole('button', { name: 'open' });
    await user.click(trigger);
    return trigger;
  }

  it('returns focus to the control that opened it when the drawer closes with Escape', async () => {
    const user = setupUser();
    render(<Page />);
    const trigger = await open(user);
    expect(panel().classList.contains('is-open')).toBe(true);
    await user.keyboard('{Escape}');
    expect(panel().classList.contains('is-open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('hands focus to the chosen destination, not the trigger, when a link closes the drawer', async () => {
    const user = setupUser();
    render(<Page />);
    const trigger = await open(user);
    const link = screen.getByRole('link', { name: 'Projects' });
    await user.click(link);
    expect(document.activeElement).toBe(document.getElementById(PROJECTS));
    expect(document.activeElement).not.toBe(trigger);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('locks page scrolling while the modal dialog is open, and releases the lock and the dialog on close', async () => {
    const user = setupUser();
    const view = render(<Page />);
    expect(root().hasAttribute(SCROLL_LOCK)).toBe(false);
    await open(user);
    expect(root().hasAttribute(SCROLL_LOCK)).toBe(true);
    expect((panel() as HTMLDialogElement).open).toBe(true);
    await user.keyboard('{Escape}');
    expect(root().hasAttribute(SCROLL_LOCK)).toBe(false);
    expect((panel() as HTMLDialogElement).open).toBe(false);
    await open(user);
    view.unmount();
    expect(root().hasAttribute(SCROLL_LOCK), 'unmounting while open releases the lock').toBe(false);
  });

  it('unlocks the page before the chosen destination is scrolled to', async () => {
    const user = setupUser();
    render(<Page />);
    await open(user);
    let lockedDuringJump: boolean | undefined;
    scrollIntoView.mockImplementation(() => {
      lockedDuringJump = root().hasAttribute(SCROLL_LOCK);
    });
    await user.click(screen.getByRole('link', { name: 'Projects' }));
    expect(lockedDuringJump).toBe(false);
  });

  it('registers no media query listener while it opens, closes and jumps', async () => {
    const user = setupUser();
    render(<Page />);
    await open(user);
    await user.keyboard('{Escape}');
    await open(user);
    await user.click(screen.getByRole('link', { name: 'Projects' }));
    expect(
      media.queries().filter((query) => media.listenerCount(query) > 0),
      'the drawer must stay open across a viewport change, so it listens to no media query',
    ).toEqual([]);
  });

  it('labels the drawer from the navigation copy', () => {
    render(<Page />);
    expect(panel().getAttribute('aria-label')).toBe(NAVIGATION[LOCALE].copy.drawerLabel);
  });
});
