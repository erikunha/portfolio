import { within } from '@testing-library/dom';
import { type ComponentType, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { ShellSection } from '@/app/_composition/ShellSection/ShellSection';
import { SiteHome } from '@/app/_composition/SiteHome';
import Home from '@/app/(en)/page';
import { aboutContent } from '@/content/about';
import { careerCredentials, credentials } from '@/content/credentials';
import { homeTakes } from '@/content/hottest-takes';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { unknowns } from '@/content/unknowns';
import { DesktopTopbar } from '@/features/chrome/ui/DesktopTopbar/DesktopTopbar.client';
import { SectionNavigationProvider } from '@/features/chrome/ui/SectionNavigation';
import { ContactSection } from '@/features/contact/ui/ContactSection/ContactSection';
import { About } from '@/features/home/about/ui/About';
import { CredentialsSection } from '@/features/home/career/ui/CredentialsSection/CredentialsSection';
import { GitLogSection } from '@/features/home/career/ui/GitLogSection';
import { HottestTakesSection } from '@/features/home/takes/ui/HottestTakesSection/HottestTakesSection';
import { UnknownsSection } from '@/features/home/takes/ui/UnknownsSection';
import { installMatchMedia } from '@/tests/support/match-media';

function firstOf<T>(arr: readonly T[]): T {
  const [first] = arr;
  if (first === undefined) throw new Error('firstOf needs a non-empty list');
  return first;
}

vi.mock('@/features/contact/ui/ContactForm', () => ({
  ContactFormLazy: () => null,
}));

vi.mock('@/features/contact/ui/ContactTimezone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/contact/ui/ContactTimezone')>()),
  ContactTimezoneLazy: () => null,
}));

const { SHELL_ISLAND_STUB_ID } = vi.hoisted(() => ({ SHELL_ISLAND_STUB_ID: 'shell-island-stub' }));

vi.mock('@/features/ask/ui/InteractiveShell/InteractiveShellLazy.client', async () => {
  const { createElement: element } = await import('react');
  return {
    InteractiveShellLazy: () => element('div', { 'data-testid': SHELL_ISLAND_STUB_ID }),
  };
});

describe('About', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
  });

  it('renders the merged panels without standalone section wrappers', async () => {
    mounted = await mountClient(createElement(About, { locale: SITE_LOCALE.en }));
    const container = mounted.container;

    expect(container.querySelector('#sec-readme')).not.toBeNull();
    expect(
      [...within(container).getAllByRole('heading', { level: 3 })].map(
        (title) => title.textContent,
      ),
    ).toEqual([
      aboutContent[SITE_LOCALE.en].whoami.title,
      aboutContent[SITE_LOCALE.en].now.title,
      aboutContent[SITE_LOCALE.en].responsibilities.title,
      aboutContent[SITE_LOCALE.en].code.title,
      aboutContent[SITE_LOCALE.en].stack.title,
    ]);
    expect(container.querySelector('#sec-now, #sec-npm-stack, #sec-responsibilities')).toBeNull();
    expect(container.querySelector('[data-role-pill]')?.getAttribute('aria-hidden')).toBe('true');
    expect(
      container.querySelectorAll('.role-typer ~ [role="status"]'),
      'the role line owns one live region, apart from the copy feedback region',
    ).toHaveLength(1);
  });
});

describe('Home page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'renders the sections in reading order in the %s server HTML',
    (locale) => {
      installMatchMedia(false);
      const doc = new DOMParser().parseFromString(
        renderToStaticMarkup(createElement(SiteHome, { locale })),
        'text/html',
      );
      const main = within(doc.body).getByRole('main', { hidden: true });
      const sections = [...main.children].filter((child) => child.matches('section[id]'));
      expect(sections.map((section) => section.id)).toEqual([
        'bio',
        'sec-shell',
        'sec-readme',
        'sec-contact',
        'sec-live-metrics',
        'sec-projects',
        'sec-git-log',
        'sec-guitar',
        'sec-hottest-takes',
      ]);
    },
  );

  it('renders exactly one h1 element', async () => {
    installMatchMedia(false);
    const doc = new DOMParser().parseFromString(
      renderToStaticMarkup(createElement(Home)),
      'text/html',
    );
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
  });

  it('opens with the shell, then About, then Contact', async () => {
    installMatchMedia(false);
    const page = document.createElement('div');
    page.innerHTML = renderToStaticMarkup(createElement(Home));
    const ids = within(page)
      .getAllByRole('region')
      .map(({ id }) => id)
      .filter((id) => id.startsWith('sec-'));
    expect(ids.slice(0, 3)).toEqual(['sec-shell', 'sec-readme', 'sec-contact']);
  });

  it('resolves every in-page topbar link to a rendered section id', async () => {
    installMatchMedia(false);
    const page = new DOMParser().parseFromString(
      renderToStaticMarkup(createElement(Home)),
      'text/html',
    );
    const topbar = document.createElement('div');
    topbar.innerHTML = renderToStaticMarkup(
      createElement(
        SectionNavigationProvider,
        { chrome: siteNavChrome(SITE_LOCALE.en), locale: SITE_LOCALE.en },
        createElement(DesktopTopbar, { brand: null }),
      ),
    );
    const targets = [
      ...within(topbar)
        .getAllByRole('link', { hidden: true })
        .filter((link) => link.getAttribute('href')?.startsWith('/#')),
    ].map((link) => (link.getAttribute('href') ?? '').slice('/#'.length));
    expect(targets.length).toBeGreaterThan(0);
    const dangling = targets.filter((id) => page.getElementById(id) === null);
    expect(
      dangling,
      'a topbar link points at an id no section renders; re-point it or restore the section',
    ).toEqual([]);
  });
});

describe('ContactSection', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
  });

  async function render(props: { defer?: boolean } = {}) {
    mounted = await mountClient(
      createElement(ContactSection as ComponentType<{ locale: SiteLocale; defer?: boolean }>, {
        locale: SITE_LOCALE.en,
        ...props,
      }),
    );
    return mounted.container;
  }

  it('renders the SUDO CONTACT --INIT module header', async () => {
    const container = await render();
    const heading = within(container).getByRole('heading', { level: 2 });
    expect(heading?.textContent).toContain('SUDO CONTACT --INIT');
  });

  it('renders without error with defer prop', async () => {
    const container = await render({ defer: true });
    expect(within(container).getByRole('heading', { level: 2 })).toBeVisible();
  });
});

describe('CredentialsSection', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
  });

  async function render() {
    mounted = await mountClient(createElement(CredentialsSection, { locale: SITE_LOCALE.en }));
    return mounted.container;
  }

  it('renders named certification, education and community groups under Career', async () => {
    const container = await render();
    const groups = [...within(container).getAllByRole('group')];
    const headings = [...within(container).getAllByRole('heading', { level: 3 })];
    const expectedGroups = [
      careerCredentials[SITE_LOCALE.en].certifications,
      careerCredentials[SITE_LOCALE.en].education,
      careerCredentials[SITE_LOCALE.en].community,
    ];
    expect(groups).toHaveLength(expectedGroups.length);
    expectedGroups.forEach((group, index) => {
      const heading = within(container).getByRole('heading', { level: 3, name: group.label });
      expect(headings[index]).toBe(heading);
      expect(groups[index]).toBe(within(container).getByRole('group', { name: group.label }));
      expect(heading?.textContent).toContain(group.label);
      expect(heading?.textContent).toContain(group.command);
      expect(groups[index]?.getAttribute('aria-labelledby')).toBe(heading?.id);
    });
    expect(container.querySelector('h2')).toBeNull();
  });

  it('renders at least one credential row', async () => {
    const container = await render();
    expect(within(container).getByText(firstOf(credentials).label, { exact: false })).toBeVisible();
  });

  it('inherits deferral from Career while retaining credential and community anchors', async () => {
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<GitLogSection locale={SITE_LOCALE.en} defer />);
    const career = container.querySelector('#sec-git-log');
    expect(
      within(career as HTMLElement).getByRole('heading', { level: 2, name: 'Career' }).textContent,
    ).toContain('Career');
    expect(career?.classList.contains('module-deferred')).toBe(true);
    expect(career?.getAttribute('data-cv-defer')).toBe('true');
    expect(container.querySelectorAll('[data-cv-defer]')).toHaveLength(1);
    const credentials = career?.querySelector('#sec-credentials');
    expect(credentials).not.toBeNull();
    expect(within(credentials as HTMLElement).getAllByRole('group')).toHaveLength(3);
    expect(credentials?.querySelector('#sec-community')).not.toBeNull();
  });
});

describe('HottestTakesSection', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
  });

  async function render(props: { defer?: boolean } = {}) {
    mounted = await mountClient(
      createElement(HottestTakesSection as ComponentType<{ locale: SiteLocale; defer?: boolean }>, {
        locale: SITE_LOCALE.en,
        ...props,
      }),
    );
    return mounted.container;
  }

  it('renders the CAT ~/HOTTEST_TAKES.MD module header', async () => {
    const container = await render();
    const heading = within(container).getByRole('heading', { level: 2 });
    expect(heading?.textContent).toContain('CAT ~/HOTTEST_TAKES.MD');
  });

  it('renders the hottest-takes list', async () => {
    const container = await render();
    const list = firstOf(within(container).getAllByRole('list'));
    expect(list).toBeVisible();
    expect(
      within(list).getByRole('heading', {
        level: 3,
        name: (name) => name.includes(firstOf(homeTakes(SITE_LOCALE.en)).thesis),
      }),
    ).toBeVisible();
  });

  it('renders five home take items', async () => {
    const container = await render();
    expect(
      within(firstOf(within(container).getAllByRole('list'))).getAllByRole('listitem'),
    ).toHaveLength(5);
    expect(
      within(container).getByRole('heading', {
        level: 3,
        name: (name) => name.includes(firstOf(homeTakes(SITE_LOCALE.en)).thesis),
      }),
    ).toBeVisible();
  });

  it('renders without error with defer prop', async () => {
    const container = await render({ defer: true });
    expect(within(container).getByRole('heading', { level: 2 })).toBeVisible();
  });
});

describe('ShellSection', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
  });

  async function render() {
    mounted = await mountClient(createElement(ShellSection, { locale: SITE_LOCALE.en }));
    return mounted.container;
  }

  it('renders the ./EXEC INTERACTIVE_SHELL module header', async () => {
    const container = await render();
    const heading = within(container).getByRole('heading', { level: 2 });
    expect(heading?.textContent).toContain('./EXEC INTERACTIVE_SHELL');
  });

  it('mounts the stubbed shell island, so no lazy import is left pending', async () => {
    const container = await render();
    expect(within(container).getByTestId(SHELL_ISLAND_STUB_ID)).toBeInTheDocument();
    expect(within(container).queryByTestId('shell-loading')).toBeNull();
  });
});

describe('UnknownsSection', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
  });

  it('renders learning items under nested headings without a separate module', async () => {
    mounted = await mountClient(createElement(UnknownsSection, { locale: SITE_LOCALE.en }));
    const { container } = mounted;
    expect(
      within(container).getByRole('heading', {
        level: 3,
        name: unknowns[SITE_LOCALE.en].learningHeading,
      }),
    ).toBeVisible();
    expect(
      within(container).getByText(firstOf(unknowns[SITE_LOCALE.en].learning).claim, {
        exact: false,
      }),
    ).toBeVisible();
    expect(container.querySelector('section')).toBeNull();
  });
});
