import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DS_NAV } from './ds-nav';

const pathnameState = vi.hoisted(() => ({ current: '/design-system' }));

vi.mock('next/navigation', () => ({
  usePathname: () => pathnameState.current,
}));

import { DsDrawerNav, PagerNav, Sidebar } from './Sidebar.client';

afterEach(() => {
  pathnameState.current = '/design-system';
});

describe('DsDrawerNav', () => {
  it('is a named navigation inside the one site menu', () => {
    render(<DsDrawerNav nav={DS_NAV} />);
    const nav = screen.getByRole('navigation', {
      name: 'Design system menu',
    });
    expect(nav.getAttribute('aria-label')).toBe('Design system menu');
  });

  it('lists every design-system page without repeating the home link', () => {
    render(<DsDrawerNav nav={DS_NAV} />);
    const labels = screen.getAllByRole('link').map((link) => link.textContent);
    expect(labels).toContain('OVERVIEW');
    expect(labels).toContain('TOKENS');
    expect(labels).toContain('COMPONENTS');
    expect(labels).toContain('WINDOW-CHROME');
    expect(labels).not.toContain('HOME');
  });

  it('marks the current page', () => {
    pathnameState.current = '/design-system/tokens';
    render(<DsDrawerNav nav={DS_NAV} />);
    const current = screen.getByRole('link', { name: 'TOKENS' });
    expect(current).toHaveAttribute('aria-current', 'page');
  });
});

describe('Sidebar rail', () => {
  it('renders the design-system navigation with the home link and page groups', () => {
    render(<Sidebar nav={DS_NAV} />);
    const nav = screen.getByRole('navigation', { name: 'Design system' });
    expect(nav.getAttribute('aria-label')).toBe('Design system');
    const labels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(labels).toContain('HOME');
    expect(labels).toContain('OVERVIEW');
    expect(labels).toContain('TOKENS');
    expect(labels).toContain('CHANGELOG');
    expect(labels).toContain('BUTTON');
  });

  it('marks the link of the current page with aria-current', () => {
    pathnameState.current = '/design-system/tokens';
    render(<Sidebar nav={DS_NAV} />);
    const nav = screen.getByRole('navigation', { name: 'Design system' });
    const current = within(nav).getByRole('link', { name: 'TOKENS' });
    expect(current).toHaveAttribute('aria-current', 'page');
    const overview = within(nav).getByRole('link', { name: 'OVERVIEW' });
    expect(overview).not.toHaveAttribute('aria-current');
  });
});

describe('PagerNav', () => {
  it('renders the pager for a page in the documentation chain', () => {
    pathnameState.current = '/design-system/tokens';
    render(<PagerNav pager={DS_NAV.pager} />);
    const pager = screen.getByRole('navigation', { name: 'Pagination' });
    expect(pager.getAttribute('aria-label')).toBe('Pagination');
  });

  it('renders nothing for a route outside the documentation chain', () => {
    pathnameState.current = '/design-system/primitives/button';
    const { container } = render(<PagerNav pager={DS_NAV.pager} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the pager on the overview route', () => {
    pathnameState.current = '/design-system';
    render(<PagerNav pager={DS_NAV.pager} />);
    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeNull();
  });
});
