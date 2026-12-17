import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '@/tests/support/user';
import { Button } from './Button';

async function clickAndReadDefaultPrevented(
  user: ReturnType<typeof setupUser>,
  target: HTMLElement,
): Promise<boolean> {
  let prevented = false;
  const record = (event: Event) => {
    prevented = event.defaultPrevented;
  };
  document.addEventListener('click', record);
  try {
    await user.click(target);
  } finally {
    document.removeEventListener('click', record);
  }
  return prevented;
}

describe('Button', () => {
  it('exposes its variant as data-variant on a button and on an anchor', () => {
    const { container } = render(
      <>
        <Button>Primary default</Button>
        <Button variant="secondary">Secondary</Button>
        <Button as="a" href="/x" variant="secondary">
          Link
        </Button>
      </>,
    );
    const variants = [...container.querySelectorAll('.btn')].map((node) =>
      node.getAttribute('data-variant'),
    );
    expect(variants).toEqual(['primary', 'secondary', 'secondary']);
  });
  it('lets the caller override data-variant', () => {
    render(<Button data-variant="custom">Custom</Button>);
    expect(screen.getByRole('button').getAttribute('data-variant')).toBe('custom');
  });
  it('renders as <button> by default', () => {
    render(<Button>Click</Button>);
    expect(screen.getByRole('button')).toBeDefined();
  });
  it('renders as <a> when as="a"', () => {
    render(
      <Button as="a" href="/test">
        Link
      </Button>,
    );
    expect(screen.getByRole('link')).toBeDefined();
  });
  it('applies disabled state and aria-disabled on anchor', () => {
    const { container } = render(
      <Button as="a" href="/test" disabled>
        Disabled
      </Button>,
    );
    const el = container.querySelector('a');
    expect(el?.getAttribute('aria-disabled')).toBe('true');
    expect(el?.getAttribute('href')).toBeNull();
    expect(el?.getAttribute('tabindex')).toBe('-1');
  });
  it('does not allow caller aria-disabled to override disabled=true on anchor', () => {
    const { container } = render(
      <Button as="a" href="/test" disabled aria-disabled="false">
        Disabled
      </Button>,
    );
    const el = container.querySelector('a');
    expect(el?.getAttribute('aria-disabled')).toBe('true');
  });
  it('preserves consumer attributes for buttons and links', () => {
    render(
      <>
        <Button id="action" className="consumer" aria-label="Run action" />
        <Button as="a" href="/test" id="destination" className="consumer" aria-label="Open page" />
      </>,
    );
    for (const [role, name, id] of [
      ['button', 'Run action', 'action'],
      ['link', 'Open page', 'destination'],
    ] as const) {
      const control = screen.getByRole(role, { name });
      expect(control.id).toBe(id);
      expect(control.classList.contains('consumer')).toBe(true);
    }
  });
  it('blocks activation of disabled buttons and anchors', async () => {
    const user = setupUser();
    const onClick = vi.fn();
    render(
      <>
        <Button disabled onClick={onClick}>
          Disabled button
        </Button>
        <Button as="a" href="/test" disabled onClick={onClick}>
          Disabled link
        </Button>
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Disabled button' }));
    expect(await clickAndReadDefaultPrevented(user, screen.getByText('Disabled link'))).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });
});
