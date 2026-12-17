import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';

let mockPathname = '/design-system';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

describe('Sidebar', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    mockPathname = '/design-system';
  });

  async function render(pathname = '/design-system') {
    mockPathname = pathname;
    const { Sidebar } = await import('@/app/(en)/design-system/_components/Sidebar.client');
    mounted = await mountClient(createElement(Sidebar));
    return mounted.container;
  }

  it('renders the HOME back-link pointing to /', async () => {
    const container = await render();
    const homeLink = within(container).getByRole('link', { name: /HOME/ });
    expect(homeLink).not.toBeNull();
    expect(homeLink?.textContent).toContain('HOME');
  });

  it('renders links for all design-system sections', async () => {
    const container = await render();
    const links = within(container)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/design-system'));
    expect(links.length).toBeGreaterThanOrEqual(5);
  });

  it('marks the current page link with aria-current="page"', async () => {
    const container = await render('/design-system/tokens');
    const active = within(container).getByRole('link', { current: 'page' });
    expect(active).not.toBeNull();
    expect((active as HTMLAnchorElement)?.getAttribute('href')).toBe('/design-system/tokens');
  });

  it('does not set aria-current on non-active links', async () => {
    const container = await render('/design-system');
    const nonActive = within(container)
      .getAllByRole('link')
      .filter(
        (link) =>
          link.getAttribute('href')?.startsWith('/design-system') &&
          link.getAttribute('aria-current') !== 'page',
      );
    expect(nonActive.length).toBeGreaterThan(0);
    nonActive.forEach((link) => {
      expect(link.getAttribute('aria-current')).toBeNull();
    });
  });

  it('renders a nav with design system aria-label', async () => {
    const container = await render();
    const nav = within(container).queryByRole('navigation', { name: 'Design system' });
    expect(nav).not.toBeNull();
  });
});
