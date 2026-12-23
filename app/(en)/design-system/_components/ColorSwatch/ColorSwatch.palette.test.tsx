import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

describe('ColorSwatch small text', () => {
  it('sets the usage note and the token name in body or secondary text, never the signal ramp', async () => {
    const { ColorSwatch } = await import(
      '@/app/(en)/design-system/_components/ColorSwatch/ColorSwatch'
    );
    const { container } = render(<ColorSwatch token="signal-500" usage="signal accent" />);
    const small = [...container.querySelectorAll('code, span')].filter((node) =>
      node.className.includes('text-xs'),
    );
    expect(small.length).toBeGreaterThan(0);
    for (const node of small) {
      expect(node.className, `${node.textContent} is 12px text in the signal ramp`).not.toMatch(
        /text-signal-/,
      );
    }
  });
});
