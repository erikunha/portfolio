import { describe, expect, it } from 'vitest';
import { createRainDraw } from './rain-draw';

const WIDTH = 160;
const HEIGHT = 80;
const FONT_SIZE = 16;
const COLUMNS = WIDTH / FONT_SIZE;
const PALETTE = { head: '#0f0', body: '#080', canvasBlack: '#000', tailFade: 'rgba(0,0,0,0.1)' };

function drawOneTick() {
  const styles: string[] = [];
  const letters: { style: string; ch: string; x: number; y: number }[] = [];
  let fillStyle = '';
  const ctx = {
    set fillStyle(value: string) {
      fillStyle = value;
      styles.push(value);
    },
    fillRect: () => undefined,
    fillText: (ch: string, x: number, y: number) => letters.push({ style: fillStyle, ch, x, y }),
    setTransform: () => undefined,
  } as unknown as CanvasRenderingContext2D;
  const draw = createRainDraw({ width: 0, height: 0 }, ctx, { baseTickMs: 1 });
  draw.resize({
    width: WIDTH,
    height: HEIGHT,
    dpr: 1,
    fontSize: FONT_SIZE,
    font: '16px monospace',
    canvasBlack: PALETTE.canvasBlack,
  });
  styles.length = 0;
  const tunables = {
    fontSize: FONT_SIZE,
    speed: 0.7,
    headColor: undefined,
    bodyColor: undefined,
    tailFade: undefined,
  };
  draw.tick(10, 1, tunables, () => PALETTE);
  return { styles, letters };
}

describe('rain letters', () => {
  it('sets each letter colour once per tick, after the tail fade', () => {
    expect(drawOneTick().styles).toEqual([PALETTE.tailFade, PALETTE.head, PALETTE.body]);
  });

  it('draws under each head the same digit in the body colour, one row up', () => {
    const { letters } = drawOneTick();
    const heads = letters.filter(({ style }) => style === PALETTE.head);
    expect(heads).toHaveLength(COLUMNS);
    expect(letters.filter(({ style }) => style === PALETTE.body)).toEqual(
      heads.map(({ ch, x, y }) => ({ style: PALETTE.body, ch, x, y: y - FONT_SIZE })),
    );
  });
});
