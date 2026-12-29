import { render, within } from '@testing-library/react';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiMetricsSection } from '@/app/_composition/AiMetricsSection';
import { ShellSection } from '@/app/_composition/ShellSection';
import { SITE_LOCALE } from '@/content/site-locale';
import { ContactSection } from '@/features/contact/ui/ContactSection';
import { About } from '@/features/home/about/ui/About';
import { GitLogSection } from '@/features/home/career/ui/GitLogSection';
import { GithubSection } from '@/features/home/github/ui/GithubSection';
import { GuitarSection } from '@/features/home/guitar/ui/GuitarSection';
import { ProjectsSection } from '@/features/home/projects/ui/ProjectsSection';
import { HottestTakesSection } from '@/features/home/takes/ui/HottestTakesSection';
import { SHELL_COMMAND_EVENT } from '@/lib/dom/events';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { setupUser } from '@/tests/support/user';
import { Footer } from './';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function serverFooter() {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(<Footer locale={SITE_LOCALE.en} />);
  return host;
}

describe('Footer server output', () => {
  it('renders both cards, shutdown and every link without running client effects', () => {
    const host = serverFooter();
    expect(host.textContent).toContain('SESSION_REPORT');
    expect(host.textContent).toContain('NETSTAT -AN');
    expect(host.textContent).toContain('[SYSTEM SHUTDOWN INITIATED]');
    expect(host.textContent).toContain('Power down.');
    expect(host.textContent).toContain('this session ends here');
    expect(host.querySelector('canvas')).toBeNull();
    expect(host.querySelector('.footer-timestamp')?.textContent).toBe('[ 0.349]');
    expect(host.textContent).toContain('closing 3 connections');
    for (const link of [
      { label: 'Home', href: '#main-content' },
      { label: 'About', href: '#sec-readme' },
      { label: 'Projects', href: '#sec-projects' },
      { label: 'GitHub', href: '#sec-github' },
      { label: 'Career', href: '#sec-git-log' },
      { label: 'Interactive shell', href: '#sec-shell' },
      { label: 'Measured', href: '#sec-live-metrics' },
      { label: 'Guitar and mixer', href: '#sec-guitar' },
      { label: 'Opinions', href: '#sec-hottest-takes' },
      { label: 'Contact', href: '#sec-contact' },
      { label: '30S_SUMMARY', href: '/summary' },
      { label: 'DESIGN_SYSTEM', href: '/design-system' },
      { label: 'LINK_IN_BIO', href: '/links/en' },
      { label: 'VIEW_CV', href: '/cv' },
      { label: 'PRIVACY', href: '/privacy' },
      { label: 'github.com/erikunha', href: 'https://github.com/erikunha' },
      { label: 'linkedin.com/in/erikunha', href: 'https://www.linkedin.com/in/erikunha/' },
      { label: 'erikunha.dev', href: 'https://www.erikunha.dev' },
      { label: '~/design_system', href: '/design-system' },
    ]) {
      const match = within(host)
        .getAllByRole('link', { hidden: true })
        .find((a) => a.getAttribute('href') === link.href && a.textContent?.includes(link.label));
      expect(match, `${link.label} must be available before hydration`).toBeDefined();
    }
  });

  it('links in-page footer links to top-level sections rendered by the page', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(
      <>
        <main id="main-content">
          <About locale={SITE_LOCALE.en} />
          <ShellSection locale={SITE_LOCALE.en} />
          <AiMetricsSection locale={SITE_LOCALE.en} />
          <ProjectsSection locale={SITE_LOCALE.en} />
          <GithubSection locale={SITE_LOCALE.en} />
          <GitLogSection locale={SITE_LOCALE.en} />
          <GuitarSection locale={SITE_LOCALE.en} defer />
          <HottestTakesSection locale={SITE_LOCALE.en} defer />
          <ContactSection locale={SITE_LOCALE.en} defer />
        </main>
        <Footer locale={SITE_LOCALE.en} />
      </>,
    );
    const main = within(host).getByRole('main');
    const topLevelSectionIds = new Set([
      main?.id,
      ...[...(main?.children ?? [])].map((section) => section.id),
    ]);
    const inPageLinks = within(within(host).getByRole('contentinfo'))
      .getAllByRole('link', { hidden: true })
      .filter((link) => link.getAttribute('href')?.startsWith('#'));

    expect(inPageLinks.length).toBeGreaterThan(0);
    for (const link of inPageLinks) {
      const targetId = link.getAttribute('href')?.slice(1);
      expect(
        topLevelSectionIds.has(targetId ?? ''),
        `${link.textContent} must target a top-level section`,
      ).toBe(true);
    }
  });

  it('renders six directory groups, each a folder row with its file count over a link list', () => {
    const host = serverFooter();
    const groups = host.querySelectorAll('.sm-groups > li');
    expect([...groups].map((group) => group.querySelector('.sm-dir')?.textContent)).toEqual([
      './whoami/',
      './work/',
      './measured/',
      './off_hours/',
      './contact/',
      './pages/',
    ]);
    for (const group of groups) {
      const links = group.querySelectorAll('ul > li > a');
      expect(links.length).toBeGreaterThan(0);
      expect(group.querySelector('.sm-count')?.textContent).toBe(
        `${links.length} ${links.length === 1 ? 'file' : 'files'}`,
      );
    }
    expect(host.querySelector('.footer-dmesg')?.getAttribute('aria-hidden')).toBe('true');
    expect(
      within(host)
        .getByRole('link', { name: 'press R to reboot, back to top' })
        ?.getAttribute('href'),
    ).toBe('#main-content');
  });

  it('renders the phone site map as one exclusive accordion with a file count per folder', () => {
    const host = serverFooter();
    const folds = [...host.querySelectorAll('.sm-folds > details.sm-fold')];
    expect(folds.map((fold) => fold.getAttribute('name'))).toEqual(Array(6).fill('footer-sitemap'));
    expect(folds.map((fold) => fold.hasAttribute('open'))).toEqual([
      false,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(folds.map((fold) => fold.querySelector('summary')?.textContent)).toEqual([
      './whoami/2 files',
      './work/3 files',
      './measured/2 files',
      './off_hours/2 files',
      './contact/1 file',
      './pages/5 files',
    ]);
    const columnLinks = [...host.querySelectorAll('.sm-groups a')].map((a) =>
      a.getAttribute('href'),
    );
    const foldLinks = [...host.querySelectorAll('.sm-folds a')].map((a) => a.getAttribute('href'));
    expect(foldLinks).toEqual(columnLinks);
  });

  it('lists the five page destinations under ./pages/', () => {
    const host = serverFooter();
    const pages = [...host.querySelectorAll('.sm-groups > li')].find(
      (group) => group.querySelector('.sm-dir')?.textContent === './pages/',
    );
    const links = [...(pages?.querySelectorAll('ul > li > a') ?? [])].map((link) => [
      link.textContent,
      link.getAttribute('href'),
    ]);
    expect(links).toEqual([
      ['30S_SUMMARY', '/summary'],
      ['DESIGN_SYSTEM', '/design-system'],
      ['LINK_IN_BIO', '/links/en'],
      ['VIEW_CV', '/cv'],
      ['PRIVACY', '/privacy'],
    ]);
  });

  it('keeps the visible reboot text inside the accessible name (WCAG 2.5.3 label in name)', () => {
    const host = render(<Footer locale={SITE_LOCALE.en} />).container;
    const link = within(host).getByRole('link', { name: 'press R to reboot, back to top' });
    const visible = (link?.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    const name = (link?.getAttribute('aria-label') ?? '').toLowerCase();
    expect(visible).toBe('press r to reboot');
    expect(name.startsWith(visible)).toBe(true);
  });
});

describe('Footer live session', () => {
  it('leaves the server clock empty and sets the visitor clock after hydration', () => {
    expect(serverFooter().querySelector('[data-sess="halt"]')?.textContent).toBe('');
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 23, 14, 5, 9));
    const mounted = render(<Footer locale={SITE_LOCALE.en} />);
    expect(mounted.container.querySelector('[data-sess="halt"]')?.textContent).toBe('14:05:09');
  });

  it('offers every netstat endpoint as a link and no copy control', () => {
    const mounted = render(<Footer locale={SITE_LOCALE.en} />);
    const endpoints = within(mounted.getByRole('table', { name: 'NETSTAT -AN' })).getAllByRole(
      'link',
    );
    expect(endpoints.map((link) => link.getAttribute('href'))).toEqual([
      'https://github.com/erikunha',
      'https://www.linkedin.com/in/erikunha/',
      'https://www.erikunha.dev',
      '/design-system',
    ]);
    expect(
      endpoints.map((link) => link.querySelector('.footer-link-glyph')?.textContent ?? null),
      'only external endpoints carry the opens-externally glyph',
    ).toEqual(['↗', '↗', '↗', null]);
    expect(
      mounted.queryByRole('button', { name: 'Copy netstat rows' }),
      'the netstat table links out, it does not copy',
    ).toBeNull();
  });

  it('starts uptime at page navigation and counts commands before the footer is reached', () => {
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockReturnValue(65_000);
    installIntersectionObserver({ supported: false });
    const mounted = render(<Footer locale={SITE_LOCALE.en} />);
    expect(mounted.container.querySelector('[data-sess="uptime"]')?.textContent).toBe('00:01:05');
    act(() => {
      window.dispatchEvent(new CustomEvent(SHELL_COMMAND_EVENT));
    });
    act(() => {
      window.dispatchEvent(new CustomEvent(SHELL_COMMAND_EVENT));
    });
    expect(mounted.container.querySelector('[data-sess="commands"]')?.textContent).toBe('2');
    mounted.unmount();
  });
});

function stubFrameQueue() {
  const pending: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending.push(callback);
    return pending.length;
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  return {
    pending,
    flush: () => {
      for (const callback of pending.splice(0)) act(() => callback(0));
    },
  };
}

describe('Footer reboot controls', () => {
  it('ignores editors, modifier keys and repeats, then focuses the heading without resetting the session', async () => {
    const user = setupUser();
    installIntersectionObserver({ supported: false });
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const mounted = render(
      <>
        <main>
          <h1>Erik Cunha</h1>
          <input aria-label="command" />
          <textarea aria-label="message" />
          <select aria-label="choice">
            <option>One</option>
          </select>
          <div contentEditable suppressContentEditableWarning>
            <span>editor</span>
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: the test needs a custom role=textbox editor that is not a native input, to prove the shortcut guard also skips editors the browser does not know as form controls */}
          <div role="textbox" tabIndex={0}>
            custom editor
          </div>
        </main>
        <Footer locale={SITE_LOCALE.en} />
      </>,
    );
    const heading = mounted.getByRole('heading', { level: 1 });
    const status = mounted.getByRole('status');
    await user.keyboard('r');
    expect(status.textContent).toBe('');
    for (const target of [
      mounted.getByRole('textbox', { name: 'command' }),
      mounted.getByRole('textbox', { name: 'message' }),
      mounted.getByRole('combobox', { name: 'choice' }),
      mounted.getByText('editor', { exact: true }),
      mounted.getByText('custom editor', { exact: true }),
    ]) {
      await user.click(target);
      await user.keyboard('r');
      expect(document.activeElement).not.toBe(heading);
      expect(status.textContent).toBe('');
    }
    const rebootLink = mounted.getByRole('link', { name: 'press R to reboot, back to top' });
    rebootLink.focus();
    for (const modifier of ['Control', 'Alt', 'Meta', 'Shift']) {
      await user.keyboard(`{${modifier}>}r{/${modifier}}`);
      expect(status.textContent).toBe('');
    }
    act(() => {
      rebootLink.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'r', repeat: true, bubbles: true }),
      );
    });
    expect(status.textContent).toBe('');
    act(() => {
      window.dispatchEvent(new CustomEvent(SHELL_COMMAND_EVENT));
    });
    expect(mounted.container.querySelector('[data-sess="commands"]')?.textContent).toBe('1');
    await user.click(rebootLink);
    expect(document.activeElement).toBe(heading);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toContain('Session rebooted');
    expect(mounted.container.querySelector('[data-sess="commands"]')?.textContent).toBe('1');
    rebootLink.focus();
    await user.keyboard('r');
    expect(document.activeElement).toBe(heading);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    const [treeLink] = mounted.getAllByRole('link', { name: 'Projects' });
    if (!treeLink) throw new Error('site map link missing');
    treeLink.focus();
    await user.keyboard('r');
    expect(document.activeElement).toBe(heading);
    expect(scrollTo).toHaveBeenCalledTimes(3);
  });

  it('lets the reboot link navigate natively when the page has no heading to focus', () => {
    installIntersectionObserver({ supported: false });
    const mounted = render(<Footer locale={SITE_LOCALE.en} />);
    const rebootLink = mounted.getByRole('link', { name: 'press R to reboot, back to top' });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    rebootLink.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    const key = new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true });
    rebootLink.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);
  });

  it('tracks the ten logical sections once and keeps maximum scroll depth', () => {
    const frames = stubFrameQueue();
    const flushFrames = frames.flush;
    const observer = installIntersectionObserver();
    const sectionIds = [
      'bio',
      'sec-readme',
      'sec-projects',
      'sec-github',
      'sec-git-log',
      'sec-shell',
      'sec-live-metrics',
      'sec-guitar',
      'sec-hottest-takes',
      'sec-contact',
    ];
    const mounted = render(
      <>
        <main>
          {sectionIds.map((id) => (
            <section key={id} id={id} />
          ))}
          <section id="bio-mobile" data-testid="hero-mobile" />
          <section id="unrelated" />
        </main>
        <Footer locale={SITE_LOCALE.en} />
      </>,
    );
    expect(observer.latest().observed).toHaveLength(11);
    expect(observer.latest().observed).not.toContain(mounted.container.querySelector('#unrelated'));
    const targets = [
      mounted.container.querySelector('#bio'),
      mounted.getByTestId('hero-mobile'),
      mounted.container.querySelector('#sec-readme'),
    ];
    act(() =>
      observer
        .latest()
        .intersect(targets.map((target) => ({ target: target as Element, isIntersecting: true }))),
    );
    expect(mounted.container.querySelector('[data-sess="seen"]')?.textContent).toBe('2');
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(2000);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(1000);
    vi.stubGlobal('scrollY', 500);
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    flushFrames();
    expect(mounted.container.querySelector('[data-sess="depth"]')?.textContent).toBe('50%');
    vi.stubGlobal('scrollY', 100);
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    flushFrames();
    expect(mounted.container.querySelector('[data-sess="depth"]')?.textContent).toBe('50%');
    expect((mounted.getByRole('meter') as HTMLMeterElement).value).toBe(50);
    const disconnect = vi.spyOn(observer.latest(), 'disconnect');
    mounted.unmount();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(observer.latest().disconnected).toBe(true);
  });
});

describe('Footer scroll depth', () => {
  it('coalesces a burst of scroll events into one measurement per frame', () => {
    installIntersectionObserver({ supported: false });
    const frames = stubFrameQueue();
    const mounted = render(<Footer locale={SITE_LOCALE.en} />);
    const scrollHeight = vi.spyOn(document.documentElement, 'scrollHeight', 'get');
    scrollHeight.mockReturnValue(2000);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(1000);
    vi.stubGlobal('scrollY', 500);
    scrollHeight.mockClear();
    for (let event = 0; event < 5; event += 1)
      act(() => {
        window.dispatchEvent(new Event('scroll'));
      });
    expect(frames.pending).toHaveLength(1);
    expect(scrollHeight).not.toHaveBeenCalled();
    expect(mounted.container.querySelector('[data-sess="depth"]')?.textContent).toBe('0%');
    frames.flush();
    expect(scrollHeight).toHaveBeenCalledTimes(1);
    expect(mounted.container.querySelector('[data-sess="depth"]')?.textContent).toBe('50%');
    mounted.unmount();
  });

  it('cancels a pending frame on unmount', () => {
    installIntersectionObserver({ supported: false });
    const cancel = vi.fn();
    vi.stubGlobal('requestAnimationFrame', () => 42);
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const mounted = render(<Footer locale={SITE_LOCALE.en} />);
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    mounted.unmount();
    expect(cancel).toHaveBeenCalledWith(42);
  });
});
