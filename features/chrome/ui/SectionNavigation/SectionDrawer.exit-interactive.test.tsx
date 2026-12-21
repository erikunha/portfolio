import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteNavChrome } from '@/content/navigation';
import { SECTION_REGISTRY } from '@/content/section-registry';
import { SITE_LOCALE } from '@/content/site-locale';
import { isModalDialog } from '@/tests/mocks/dialog-shim';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installMatchMedia } from '@/tests/support/match-media';
import { setupUser } from '@/tests/support/user';
import { DRAWER_ID } from './navigationIds';
import { SectionNavigation } from './SectionDrawer.client';
import {
  SectionNavigationProvider,
  useSectionNavigation,
} from './SectionNavigationProvider.client';

const LOCALE = SITE_LOCALE.en;
const SCROLL_LOCK = 'data-scroll-locked';
const SLIDE_MS = 200;
const CONTACT_SECTION_ID = 'sec-contact';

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
      <SectionNavigation />
      <main id="main-content" tabIndex={-1}>
        {SECTION_REGISTRY.map(({ id }) => (
          <section key={id} id={id} tabIndex={-1} />
        ))}
      </main>
    </SectionNavigationProvider>
  );
}

const panel = () => document.getElementById(DRAWER_ID) as HTMLDialogElement;

function endSlide() {
  const event = new Event('transitionend', { bubbles: true });
  Object.defineProperty(event, 'propertyName', { value: 'transform' });
  act(() => {
    panel().dispatchEvent(event);
  });
}

describe('the drawer once it has been dismissed and is still sliding out', () => {
  let scrollIntoView: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    installMatchMedia(false);
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView =
      scrollIntoView as unknown as typeof Element.prototype.scrollIntoView;
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    installIntersectionObserver({ supported: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function openSliding(user = setupUser()) {
    render(<Page />);
    panel().style.transitionDuration = `${SLIDE_MS}ms`;
    const trigger = screen.getByRole('button', { name: 'open' });
    await user.click(trigger);
    expect(isModalDialog(panel()), 'an open drawer is modal').toBe(true);
    return trigger;
  }

  it('is no longer modal, so the page takes input while the panel is still on screen', async () => {
    const user = setupUser();
    await openSliding(user);
    await user.keyboard('{Escape}');
    expect(panel().open, 'the panel is still drawn').toBe(true);
    expect(isModalDialog(panel()), 'a modal dialog keeps the page inert for the whole slide').toBe(
      false,
    );
    expect(document.documentElement.hasAttribute(SCROLL_LOCK)).toBe(false);
  });

  it('has already returned focus to the trigger', async () => {
    const user = setupUser();
    const trigger = await openSliding(user);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(trigger);
  });

  it('has already scrolled to the chosen section and focused it', async () => {
    const user = setupUser();
    await openSliding(user);
    await user.click(screen.getByRole('link', { name: 'Contact' }));
    expect(panel().open).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.getElementById(CONTACT_SECTION_ID));
    endSlide();
    expect(panel().open).toBe(false);
    expect(scrollIntoView, 'the end of the slide does not scroll again').toHaveBeenCalledTimes(1);
  });

  it('is modal again when it reopens before the slide ends', async () => {
    const user = setupUser();
    const trigger = await openSliding(user);
    await user.keyboard('{Escape}');
    await user.click(trigger);
    expect(isModalDialog(panel())).toBe(true);
    expect(document.documentElement.hasAttribute(SCROLL_LOCK)).toBe(true);
    endSlide();
    expect(isModalDialog(panel()), 'the old slide cannot close the reopened drawer').toBe(true);
    expect(panel().open).toBe(true);
  });

  it('keeps the panel inert while it slides out and clears it when the slide ends', async () => {
    const user = setupUser();
    await openSliding(user);
    await user.keyboard('{Escape}');
    expect(panel().inert, 'no focus or click can reach the closing panel').toBe(true);
    expect(panel().hasAttribute('data-exiting')).toBe(true);
    endSlide();
    expect(panel().inert).toBe(false);
    expect(
      panel().hasAttribute('data-exiting'),
      'the final close ran at the end of the slide',
    ).toBe(false);
    expect(panel().open).toBe(false);
  });

  it('is no longer inert when it reopens before the slide ends', async () => {
    const user = setupUser();
    const trigger = await openSliding(user);
    await user.keyboard('{Escape}');
    expect(panel().inert).toBe(true);
    await user.click(trigger);
    expect(panel().inert).toBe(false);
    expect(panel().hasAttribute('data-exiting')).toBe(false);
  });
});
