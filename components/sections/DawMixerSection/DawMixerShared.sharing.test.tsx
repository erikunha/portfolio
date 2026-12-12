import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PLUGIN_STRENGTH_STEPS } from '@/content/daw-mixer';
import { StrengthDots } from './DawMixerShared';

const DESKTOP_DOT = 'w-tight h-1';
const MOBILE_DOT = 'w-1 h-pip';

describe('StrengthDots', () => {
  it('hands back one shared set of dots for the same strength and size, so the flight payload serializes it once', () => {
    const first = StrengthDots({ strength: 3, dotClassName: DESKTOP_DOT });
    const again = StrengthDots({ strength: 3, dotClassName: DESKTOP_DOT });
    expect(again).toBe(first);
  });

  it('keeps a different strength or a different size apart', () => {
    const base = StrengthDots({ strength: 3, dotClassName: DESKTOP_DOT });
    expect(StrengthDots({ strength: 4, dotClassName: DESKTOP_DOT })).not.toBe(base);
    expect(StrengthDots({ strength: 3, dotClassName: MOBILE_DOT })).not.toBe(base);
  });

  it.each([0, 2, PLUGIN_STRENGTH_STEPS])('lights %i of the dots and dims the rest', (strength) => {
    const html = renderToStaticMarkup(
      <StrengthDots strength={strength} dotClassName={MOBILE_DOT} />,
    );
    expect(html.match(/<span /g)).toHaveLength(PLUGIN_STRENGTH_STEPS);
    expect(html.match(/meter-fill/g) ?? []).toHaveLength(strength);
    expect(html.match(/meter-dim/g) ?? []).toHaveLength(PLUGIN_STRENGTH_STEPS - strength);
  });
});
