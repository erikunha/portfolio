import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OnThisPage } from './OnThisPage';

describe('OnThisPage', () => {
  it('renders no navigation, and no orphan title, when the page has no sections', () => {
    const { container } = render(<OnThisPage items={[]} />);
    expect(screen.queryByRole('navigation', { name: 'On this page' })).not.toBeInTheDocument();
    expect(container.textContent).toBe('');
  });

  it('renders every section as a link to its heading', () => {
    render(
      <OnThisPage
        items={[
          { id: 'sections', label: 'Sections' },
          { id: 'principles', label: 'Principles' },
        ]}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'On this page' });
    const links = within(nav)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
    expect(within(nav).getByRole('link', { name: 'Sections' })).toBeVisible();
    expect(within(nav).getByRole('link', { name: 'Principles' })).toBeVisible();
    expect(links).toEqual([
      ['Sections', '#sections'],
      ['Principles', '#principles'],
    ]);
  });
});
