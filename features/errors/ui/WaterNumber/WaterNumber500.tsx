import { type Glyph, numberRows, ZERO } from './number-rows';
import { WaterCanvasLazy } from './WaterCanvasLazy.client';

const FIVE: Glyph = [
  'pa6 pa6 pa6 npc npc npc npc p9s pa0 pa6 1r v f f npr oin cn2 6bg 35k',
  '1kv 1kv 1ds 1ds 1ds 1ds 1ks 1ku f 7 7 1dz 1hr se e4',
];

export function WaterFrame({ code, glyphs }: { code: '404' | '500'; glyphs: readonly Glyph[] }) {
  return (
    <div aria-hidden="true" className="water-number" data-code={code}>
      <pre>
        <span>{numberRows(glyphs, false)}</span>
        <span>{numberRows(glyphs, true)}</span>
      </pre>
      <WaterCanvasLazy broken={code === '500'} />
    </div>
  );
}

export function WaterNumber(_props: { code: '500' }) {
  return <WaterFrame code="500" glyphs={[FIVE, ZERO, ZERO]} />;
}
