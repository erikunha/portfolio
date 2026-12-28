import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  contextSnapshots,
  LOCALE,
  leave,
  MOTION_STORAGE_KEY,
  navLink,
  observers,
  Page,
  Probe,
  panel,
  report,
  reveal,
  setup,
  Trigger,
  toggleState,
} from '@/__tests__/helpers/SectionNavigation.setup';
import { TOPBAR_MOTION_LABEL } from '@/content/motion-toggle';
import { HIRE_ACCESSIBLE_NAME } from '@/content/nav';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { SECTION_REGISTRY } from '@/content/section-registry';
import { DesktopTopbar } from '@/features/chrome/ui/DesktopTopbar/DesktopTopbar.client';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { setupUser } from '@/tests/support/user';
import { SectionNavigation, SectionNavigationProvider } from './';

async function clickPrevented(target: HTMLElement, user = setupUser()) {
  const listener = vi.fn((event: MouseEvent) => event.defaultPrevented);
  document.addEventListener('click', listener, { once: true });
  try {
    await user.click(target);
    expect(listener).toHaveBeenCalledOnce();
    return listener.mock.results[0]?.value;
  } finally {
    document.removeEventListener('click', listener);
  }
}

describe('SectionNavigation', () => {
  const fixture = setup();

  it('lists the nine registry destinations in order, each linking to its section', () => {
    render(<Page />);
    const links = within(
      screen.getByRole('navigation', { name: 'Page sections', hidden: true }),
    ).getAllByRole('link', { hidden: true });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      SECTION_REGISTRY.map(({ id }) => `/#${id}`),
    );
    expect(links.map((link) => link.querySelector('.nav-label')?.textContent)).toEqual(
      SECTION_REGISTRY.map(({ label }) => label[LOCALE]),
    );
  });

  it('groups the destinations under labelled headings', () => {
    render(<Page />);
    for (const group of NAVIGATION[LOCALE].groups) {
      const region = screen.getByRole('list', { name: group.title, hidden: true });
      expect(within(region).getAllByRole('link', { hidden: true })).toHaveLength(
        group.sectionIds.length,
      );
    }
  });

  it('marks Home current first, then only the section the observer reports', () => {
    render(<Page />);
    expect(navLink('Home').getAttribute('aria-current')).toBe('location');
    reveal(document.getElementById('sec-projects'));
    expect(navLink('Projects').getAttribute('aria-current')).toBe('location');
    expect(
      screen
        .getByRole('navigation', { name: 'Page sections', hidden: true })
        .querySelectorAll('[aria-current]'),
      'exactly one destination is current',
    ).toHaveLength(1);
  });

  it('shows the current section in the desktop topbar and jumps to it on click', async () => {
    render(
      <SectionNavigationProvider chrome={siteNavChrome(LOCALE)} locale={LOCALE}>
        <DesktopTopbar brand={null} />
        <main id="main-content" tabIndex={-1}>
          {SECTION_REGISTRY.map(({ id }) => (
            <section key={id} id={id} tabIndex={-1} />
          ))}
        </main>
      </SectionNavigationProvider>,
    );
    const projects = screen.getByRole('link', { name: /^projects$/i });
    expect(projects.getAttribute('aria-current')).toBeNull();
    reveal(document.getElementById('sec-projects'));
    expect(projects.getAttribute('aria-current')).toBe('location');

    const contact = screen.getByRole('link', { name: /^contact$/i });
    expect(await clickPrevented(contact)).toBe(true);
    expect(fixture.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(document.getElementById('sec-contact'));
  });

  it('keeps the context value stable across renders that change nothing', () => {
    contextSnapshots.length = 0;
    const chrome = siteNavChrome(LOCALE);
    const { rerender } = render(
      <SectionNavigationProvider chrome={chrome} locale={LOCALE}>
        <Probe />
      </SectionNavigationProvider>,
    );
    rerender(
      <SectionNavigationProvider chrome={chrome} locale={LOCALE}>
        <Probe />
      </SectionNavigationProvider>,
    );
    expect(contextSnapshots.length).toBeGreaterThanOrEqual(2);
    expect(contextSnapshots.at(-1)).toBe(contextSnapshots.at(-2));
  });

  it('keeps the context value identical when the section, the drawer or the motion state change', async () => {
    const user = setupUser();
    contextSnapshots.length = 0;
    render(
      <SectionNavigationProvider chrome={siteNavChrome(LOCALE)} locale={LOCALE}>
        <Probe />
        <Trigger />
        <SectionNavigation />
        <main id="main-content" tabIndex={-1}>
          {SECTION_REGISTRY.map(({ id }) => (
            <section key={id} id={id} tabIndex={-1} />
          ))}
        </main>
      </SectionNavigationProvider>,
    );
    reveal(document.getElementById('sec-projects'));
    expect(navLink('Projects').getAttribute('aria-current'), 'the section changed').toBe(
      'location',
    );
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(panel().classList.contains('is-open'), 'the drawer opened').toBe(true);
    const motion = screen.getByRole('button', { name: 'MOTION' });
    await user.click(motion);
    expect(motion?.getAttribute('aria-pressed'), 'the motion state changed').toBe('false');
    expect(
      new Set(contextSnapshots).size,
      'the navigation context value changed after the first render: a context value that changes after hydration forces every dehydrated Suspense boundary below the provider to client-render, so scroll, drawer and motion state belong in the external store',
    ).toBe(1);
  });

  it('observes every registry section with one observer and maps the mobile hero to Home', () => {
    render(<Page withHome={false} />);
    expect(observers.instances).toHaveLength(1);
    expect(observers.instances[0]?.observed.length).toBe(SECTION_REGISTRY.length);
    reveal(document.getElementById('sec-contact'));
    expect(navLink('Contact').getAttribute('aria-current')).toBe('location');
    reveal(screen.getByTestId('hero-mobile'));
    expect(navLink('Home').getAttribute('aria-current')).toBe('location');
  });

  it('marks the earliest section in the document when several intersect together', () => {
    render(<Page />);
    report(
      [document.getElementById('sec-projects'), true],
      [document.getElementById('sec-contact'), true],
    );
    expect(navLink('Projects').getAttribute('aria-current')).toBe('location');
    expect(navLink('Contact').hasAttribute('aria-current')).toBe(false);
  });

  it('keeps the last current section when nothing intersects', () => {
    render(<Page />);
    reveal(document.getElementById('sec-projects'));
    leave(document.getElementById('sec-projects'));
    expect(navLink('Projects').getAttribute('aria-current')).toBe('location');
  });

  it('disconnects the observer on unmount', () => {
    const view = render(<Page />);
    const observer = observers.instances[0];
    view.unmount();
    expect(observer?.observed.length).toBe(0);
  });

  it('renders without IntersectionObserver', () => {
    installIntersectionObserver({ supported: false });
    render(<Page />);
    expect(navLink('Home').getAttribute('aria-current')).toBe('location');
  });

  it('jumps to a section with smooth scrolling and moves focus to it', async () => {
    render(<Page />);
    const prevented = await clickPrevented(navLink('Projects'));
    expect(prevented, 'default navigation is replaced by the scripted jump').toBe(true);
    expect(fixture.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(document.activeElement).toBe(document.getElementById('sec-projects'));
  });

  it('corrects once when deferred sections shift the target before scrolling settles', async () => {
    const user = setupUser();
    render(<Page />);
    const target = document.getElementById('sec-contact') as HTMLElement;
    const rect = vi.spyOn(target, 'getBoundingClientRect');
    await user.click(navLink('Contact'));
    expect(fixture.scrollIntoView).toHaveBeenCalledTimes(1);
    rect.mockReturnValue({ top: 2800 } as DOMRect);
    window.dispatchEvent(new Event('scrollend'));
    expect(fixture.scrollIntoView).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('scrollend'));
    expect(fixture.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('keeps one pending correction: a newer jump replaces the older one', async () => {
    const user = setupUser();
    render(<Page />);
    const contact = document.getElementById('sec-contact') as HTMLElement;
    const projects = document.getElementById('sec-projects') as HTMLElement;
    const contactRect = vi.spyOn(contact, 'getBoundingClientRect');
    const projectsRect = vi.spyOn(projects, 'getBoundingClientRect');
    await user.click(navLink('Contact'));
    await user.click(navLink('Projects'));
    contactRect.mockReturnValue({ top: 2800 } as DOMRect);
    projectsRect.mockReturnValue({ top: 2800 } as DOMRect);
    expect(fixture.scrollIntoView).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('scrollend'));
    expect(fixture.scrollIntoView).toHaveBeenCalledTimes(3);
    expect(fixture.scrollIntoView.mock.contexts.at(-1)).toBe(projects);
    window.dispatchEvent(new Event('scrollend'));
    expect(fixture.scrollIntoView).toHaveBeenCalledTimes(3);
  });

  it('drops the pending correction when the next jump is Home', async () => {
    const user = setupUser();
    render(<Page />);
    const contact = document.getElementById('sec-contact') as HTMLElement;
    vi.spyOn(contact, 'getBoundingClientRect').mockReturnValue({ top: 2800 } as DOMRect);
    await user.click(navLink('Contact'));
    await user.click(navLink('Home'));
    window.dispatchEvent(new Event('scrollend'));
    expect(fixture.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['wheel', () => window.dispatchEvent(new Event('wheel'))],
    ['touchstart', () => window.dispatchEvent(new Event('touchstart'))],
    ['keydown', (user: ReturnType<typeof setupUser>) => user.keyboard('{ArrowDown}')],
    [
      'pointerdown',
      (user: ReturnType<typeof setupUser>) =>
        user.pointer({ keys: '[MouseLeft]', target: document.body }),
    ],
  ])('drops the pending correction once the visitor scrolls by %s', async (_, userInput) => {
    const user = setupUser();
    render(<Page />);
    const target = document.getElementById('sec-contact') as HTMLElement;
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: 2800 } as DOMRect);
    await user.click(navLink('Contact'));
    await userInput(user);
    window.dispatchEvent(new Event('scrollend'));
    expect(fixture.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('drops a correction that never saw its own scroll end', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
    const user = setupUser();
    try {
      render(<Page />);
      const target = document.getElementById('sec-contact') as HTMLElement;
      vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ top: 2800 } as DOMRect);
      await user.click(navLink('Contact'));
      vi.advanceTimersByTime(5000);
      window.dispatchEvent(new Event('scrollend'));
      expect(fixture.scrollIntoView).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('aligns a jump that came to rest under the header', async () => {
    const user = setupUser();
    render(<Page />);
    const target = document.getElementById('sec-contact') as HTMLElement;
    const rect = vi.spyOn(target, 'getBoundingClientRect');
    await user.click(navLink('Contact'));
    rect.mockReturnValue({ top: 21 } as DOMRect);
    window.dispatchEvent(new Event('scrollend'));
    expect(fixture.scrollIntoView).toHaveBeenLastCalledWith({ block: 'start' });
    expect(fixture.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('does not smooth-scroll once the motion toggle is off', async () => {
    const user = setupUser();
    render(<Page />);
    document.body.dataset.motion = 'reduce';
    await user.click(navLink('Career'));
    expect(fixture.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
  });

  it('smooth-scrolls and reads MOTION: ON on a first visit over a reduced-motion system', async () => {
    const user = setupUser();
    fixture.reducedMotion = true;
    render(<Page />);
    await user.click(navLink('Career'));
    expect(fixture.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(screen.getByRole('button', { name: 'MOTION', hidden: true }).textContent).toContain(
      NAVIGATION[LOCALE].copy.motionOn,
    );
  });

  it('reads MOTION: OFF and stays on auto scroll when the visitor stored OFF', async () => {
    const user = setupUser();
    localStorage.setItem(MOTION_STORAGE_KEY, 'off');
    render(<Page />);
    await user.click(navLink('Career'));
    expect(fixture.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
    expect(screen.getByRole('button', { name: 'MOTION', hidden: true }).textContent).toContain(
      NAVIGATION[LOCALE].copy.motionOff,
    );
    localStorage.removeItem(MOTION_STORAGE_KEY);
  });

  it('sends Home to the top of the page and focuses the main landmark', async () => {
    const user = setupUser();
    render(<Page />);
    await user.click(navLink('Home'));
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(document.activeElement).toBe(document.getElementById('main-content'));
  });

  it('leaves the browser default alone when the target is missing or the click is modified', async () => {
    render(<Page />);
    document.getElementById('sec-guitar')?.remove();
    expect(await clickPrevented(navLink('Guitar and mixer'))).toBe(false);
    const user = setupUser();
    await user.keyboard('{Meta>}');
    try {
      expect(await clickPrevented(navLink('About'), user)).toBe(false);
    } finally {
      await user.keyboard('{/Meta}');
    }
    expect(fixture.scrollIntoView).not.toHaveBeenCalled();
  });

  it('links to the design system and to LinkedIn in a new tab', () => {
    render(<Page />);
    const ds = within(panel()).getByRole('link', { name: 'DESIGN_SYSTEM', hidden: true });
    expect(ds.getAttribute('href')).toBe('/design-system');
    const linkedin = within(panel()).getByRole('link', {
      name: HIRE_ACCESSIBLE_NAME[LOCALE],
      hidden: true,
    });
    expect(linkedin.getAttribute('target')).toBe('_blank');
    expect(linkedin.getAttribute('rel')).toContain('noopener');
    expect(linkedin.getAttribute('aria-label')).toBe(HIRE_ACCESSIBLE_NAME[LOCALE]);
  });

  it('lists the reading views and the design system in the drawer foot', () => {
    render(<Page />);
    const foot = document.querySelector('.menu-foot') as HTMLElement;
    const links = within(foot).getAllByRole('link', { hidden: true });
    const hrefs = links.map((link) => link.getAttribute('href'));

    expect(hrefs).toEqual([
      '/cv',
      '/summary',
      '/links/en',
      '/design-system',
      'https://www.linkedin.com/in/erikunha/',
    ]);
    expect(links.map((link) => link.querySelector('.nav-label')?.textContent)).toEqual([
      'VIEW_CV',
      '30S_SUMMARY',
      'LINKS',
      'DESIGN_SYSTEM',
      'LinkedIn',
    ]);
  });

  it('renders no section-count badge in the drawer head', () => {
    render(<Page />);
    expect(document.querySelector('.menu-badge')).toBeNull();
    expect(document.querySelector('[data-section-count]')).toBeNull();
  });

  it('offers no search row and ignores the Cmd or Ctrl K shortcut', async () => {
    const user = setupUser();
    render(<Page />);

    expect(document.querySelector('.menu-search')).toBeNull();
    expect(document.querySelector('.search-trigger')).toBeNull();
    expect(document.querySelector('[aria-keyshortcuts]')).toBeNull();

    await user.keyboard('{Meta>}k{/Meta}');
    await user.keyboard('{Control>}k{/Control}');

    expect(screen.queryByRole('dialog', { name: 'Section menu' })).toBeNull();
  });

  it('keeps the language switch out of the drawer', () => {
    fixture.mockPathname = '/';
    render(<Page />);

    expect(
      within(panel()).queryByRole('navigation', {
        name: NAVIGATION[LOCALE].copy.langSwitchLabel,
        hidden: true,
      }),
    ).toBeNull();
    expect(panel().querySelector('[data-lang-switch]')).toBeNull();
    expect(panel().querySelector('a[hreflang]')).toBeNull();
    expect(panel().querySelector('.menu-lang, [data-lang-switch]')).toBeNull();
  });

  it('shares one motion state between the drawer toggle and the topbar toggle', async () => {
    const user = setupUser();
    render(<Page />);
    const toggle = screen.getByRole('button', { name: 'MOTION', hidden: true });

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggleState(toggle)).toBe(NAVIGATION[LOCALE].copy.motionOn);

    await user.click(toggle);

    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggleState(toggle)).toBe(NAVIGATION[LOCALE].copy.motionOff);
  });

  it('keeps one fixed accessible name on the drawer motion toggle and leaves the state to aria-pressed', async () => {
    const user = setupUser();
    render(<Page />);
    const toggle = screen.getByRole('button', { name: 'MOTION', hidden: true });

    expect(
      screen.getByRole('button', { name: 'MOTION', pressed: true, hidden: true }),
      'a name that spells the state ("MOTION: ON") on top of aria-pressed is announced twice and contradicts itself after a toggle',
    ).toBe(toggle);

    await user.click(toggle);

    expect(screen.getByRole('button', { name: 'MOTION', pressed: false, hidden: true })).toBe(
      toggle,
    );
    expect(toggleState(toggle), 'the visible text still spells the state').toBe(
      NAVIGATION[LOCALE].copy.motionOff,
    );
  });

  it('takes the accessible name of the drawer motion toggle from its visible label, with the state kept out of it', () => {
    render(<Page />);
    const toggle = screen.getByRole('button', { name: 'MOTION', hidden: true });
    const visibleLabel = [...toggle.childNodes]
      .filter(
        (node) => !(node instanceof HTMLElement && node.getAttribute('aria-hidden') === 'true'),
      )
      .map((node) => node.textContent ?? '')
      .join('')
      .trim();

    expect(visibleLabel).toBe(TOPBAR_MOTION_LABEL);
    expect(
      toggle.hasAttribute('aria-label'),
      'WCAG 2.5.3: an aria-label that differs from the visible text breaks voice control; the name comes from the visible label',
    ).toBe(false);
    expect(
      screen.getByRole('button', { name: visibleLabel, hidden: true }),
      'the state word is aria-hidden, so the name is the label alone and aria-pressed carries the state',
    ).toBe(toggle);
  });
});
