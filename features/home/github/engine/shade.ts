const PARTS = ['[data-city-copy]', '.github-city-months'];
const EXTRA = '[data-city-shade]';
const MOST = 16;
const EDGES = 4;
const LEAST_PX = 2;

export function shadesOf(canvas: HTMLCanvasElement): number[] {
  const scope = canvas.closest('.github-city, [data-city-scope]');
  const from = canvas.getBoundingClientRect();
  const boxes = [
    ...PARTS.map((part) => scope?.querySelector(part)),
    ...(scope?.querySelectorAll(EXTRA) ?? []),
  ].slice(0, MOST);
  return boxes.flatMap((part) => {
    const box = part?.getBoundingClientRect();
    if (!box || box.width < LEAST_PX) return new Array<number>(EDGES).fill(0);
    return [box.left - from.left, box.top - from.top, box.right - from.left, box.bottom - from.top];
  });
}
