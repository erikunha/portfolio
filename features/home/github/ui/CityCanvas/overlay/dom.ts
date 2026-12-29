type Attributes = Record<string, string | boolean | ((event: Event) => void)>;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === 'function') node.addEventListener(name, value);
    else if (value !== false) node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children);
  return node;
}

export const button = (
  name: string,
  press: () => void,
  extra: Attributes = {},
): HTMLButtonElement =>
  el('button', { type: 'button', 'aria-label': name, title: name, click: press, ...extra });

const SVG_SPACE = 'http://www.w3.org/2000/svg';

export type Stroke = { d: string; name?: string };

export function drawing(box: string, strokes: readonly Stroke[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_SPACE, 'svg');
  svg.setAttribute('viewBox', box);
  svg.setAttribute('aria-hidden', 'true');
  for (const { d, name } of strokes) {
    const path = document.createElementNS(SVG_SPACE, 'path');
    path.setAttribute('d', d);
    if (name) path.setAttribute('class', name);
    svg.append(path);
  }
  return svg;
}
