import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';

describe('ColorSwatch', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
  });

  async function render(props: { token: string; usage?: string }) {
    const { ColorSwatch } = await import(
      '@/app/(en)/design-system/_components/ColorSwatch/ColorSwatch'
    );
    mounted = await mountClient(createElement(ColorSwatch, props));
    return mounted.container;
  }

  it('renders the --color-<token> name in a <code> element', async () => {
    const container = await render({ token: 'signal-500' });
    const code = within(container).getByRole('code');
    expect(code.textContent).toBe('--color-signal-500');
  });

  it('renders the resolved color value from theme.css', async () => {
    const container = await render({ token: 'signal-500' });
    expect(container.textContent).toContain('#00ff41');
  });

  it('renders null for an unknown token', async () => {
    const container = await render({ token: 'does-not-exist' });
    expect(container.firstChild).toBeNull();
  });

  it('renders the usage label when provided', async () => {
    const container = await render({ token: 'signal-500', usage: 'signal accent' });
    expect(container.textContent).toContain('signal accent');
  });

  it('renders a color swatch div with background style set', async () => {
    const container = await render({ token: 'carbon-900' });
    const swatch = container.querySelector('[aria-hidden="true"]') as HTMLElement | null;
    expect(swatch).not.toBeNull();
    expect(swatch?.style.background).toBeTruthy();
  });
});
