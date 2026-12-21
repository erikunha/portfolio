import { render as renderComponent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

describe('ColorSwatch', () => {
  async function render(props: { token: string; usage?: string }) {
    const { ColorSwatch } = await import(
      '@/app/(en)/design-system/_components/ColorSwatch/ColorSwatch'
    );
    return renderComponent(<ColorSwatch {...props} />).container;
  }

  it('renders the --color-<token> name in a <code> element', async () => {
    await render({ token: 'signal-500' });
    expect(screen.getByRole('code').textContent).toBe('--color-signal-500');
  });

  it('renders the resolved color value from theme.css', async () => {
    await render({ token: 'signal-500' });
    expect(screen.getByText('#00ff41')).toBeVisible();
  });

  it('renders null for an unknown token', async () => {
    const container = await render({ token: 'does-not-exist' });
    expect(container.firstChild).toBeNull();
  });

  it('renders the usage label when provided', async () => {
    await render({ token: 'signal-500', usage: 'signal accent' });
    expect(screen.getByText('signal accent')).toBeVisible();
  });

  it('renders a color swatch div with background style set', async () => {
    const container = await render({ token: 'carbon-900' });
    const swatch = container.querySelector('[aria-hidden="true"]') as HTMLElement | null;
    expect(swatch).not.toBeNull();
    expect(swatch?.style.background).toBeTruthy();
  });
});
