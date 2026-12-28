import { render as renderComponent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DS_NAV } from './ds-nav';

let mockPathname = '/design-system';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

describe('Sidebar', () => {
  afterEach(() => {
    mockPathname = '/design-system';
  });

  async function render(pathname = '/design-system') {
    mockPathname = pathname;
    const { Sidebar } = await import('@/app/(en)/design-system/_components/Sidebar.client');
    renderComponent(<Sidebar nav={DS_NAV} />);
  }

  it('renders the HOME back-link pointing to /', async () => {
    await render();
    const homeLink = screen.getByRole('link', { name: /HOME/ });
    expect(homeLink).toBeVisible();
    expect(homeLink).toHaveAttribute('href', '/');
  });

  it('renders links for all design-system sections', async () => {
    await render();
    const links = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/design-system'));
    expect(links.length).toBeGreaterThanOrEqual(5);
  });

  it('marks the current page link with aria-current="page"', async () => {
    await render('/design-system/tokens');
    const active = screen.getByRole('link', { current: 'page' });
    expect(active).toHaveAttribute('href', '/design-system/tokens');
  });

  it('does not set aria-current on non-active links', async () => {
    await render('/design-system');
    const nonActive = screen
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
    await render();
    const nav = screen.getByRole('navigation', { name: 'Design system' });
    expect(nav).toBeVisible();
  });
});
