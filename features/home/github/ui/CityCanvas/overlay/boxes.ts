export type Box = { left: number; top: number; right: number; bottom: number };

const EDGES = 4;
const BOTTOM = EDGES - 1;

export const covers = (a: Box, b: Box, gap = 0): boolean =>
  a.left < b.right + gap &&
  b.left < a.right + gap &&
  a.top < b.bottom + gap &&
  b.top < a.bottom + gap;

export const within = (canvas: Element) => {
  const from = canvas.getBoundingClientRect();
  return (element: Element): Box => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left - from.left,
      top: rect.top - from.top,
      right: rect.right - from.left,
      bottom: rect.bottom - from.top,
    };
  };
};

export function shadesOf(most: number) {
  const shade = new Array<number>(most * EDGES);
  return (fixed: readonly Box[], seats: readonly { box: Box }[]): number[] => {
    for (let index = 0; index < most; index++) {
      const box = index < fixed.length ? fixed[index] : seats[index - fixed.length]?.box;
      const offset = index * EDGES;
      shade[offset] = box?.left ?? 0;
      shade[offset + 1] = box?.top ?? 0;
      shade[offset + 2] = box?.right ?? 0;
      shade[offset + BOTTOM] = box?.bottom ?? 0;
    }
    return shade;
  };
}
