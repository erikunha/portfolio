import { type Glyph, ZERO } from './number-rows';
import { WaterNumber as BrokenNumber, WaterFrame } from './WaterNumber500';

const FOUR: Glyph = [
  '3g 70 70 e4 sc 1j0 1j0 30c 664 5z0 bwc ojg pa7 pa7 pa7 1o 1o 1o 1o',
  'u 1q 3i 3i 72 72 da pq pq 1kv 1kv 1kv u u u',
];

export function WaterNumber({ code }: { code: '404' | '500' }) {
  return code === '404' ? (
    <WaterFrame code="404" glyphs={[FOUR, ZERO, FOUR]} />
  ) : (
    <BrokenNumber code="500" />
  );
}
