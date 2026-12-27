import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WaterNumber } from './index';
import { WaterNumber as ErrorPageNumber } from './WaterNumber500';

function served(element: React.ReactElement) {
  const host = document.createElement('div');
  host.innerHTML = renderToString(element);
  const spans = Array.from(host.getElementsByTagName('span'), (span) =>
    (span.textContent ?? '').split('\n').map((line) => line.replace(/\d/g, '#')),
  );
  return { host, wrapper: host.firstElementChild, spans };
}

const digits = (lines: string[], cols: number) =>
  [0, 1, 2].map((i) => lines.map((line) => line.slice(i * (cols + 2), i * (cols + 2) + cols)));

describe.each([
  { code: '404', element: <WaterNumber code="404" /> },
  { code: '500', element: <WaterNumber code="500" /> },
])('the $code number on the server', ({ code, element }) => {
  it('is digits in a hidden pre, with no canvas', () => {
    const { host, wrapper, spans } = served(element);

    expect(wrapper?.className).toBe('water-number');
    expect(wrapper).toHaveAttribute('aria-hidden', 'true');
    expect(wrapper).toHaveAttribute('data-code', code);
    expect(wrapper?.children).toHaveLength(1);
    expect(spans.map((lines) => lines.length)).toEqual([19, 15]);
    expect(host.getElementsByTagName('canvas')).toHaveLength(0);
  });
});

describe('the 500 number on the route error page', () => {
  it('is the same markup from the module that leaves the 404 shapes behind', () => {
    expect(renderToString(<ErrorPageNumber code="500" />)).toBe(
      renderToString(<WaterNumber code="500" />),
    );
  });
});

describe.each([
  { size: 0, cols: 15 },
  { size: 1, cols: 11 },
])('the shapes, $cols columns a digit', ({ size, cols }) => {
  it('reads 404 as two equal fours around a hollow zero', () => {
    const lines = served(<WaterNumber code="404" />).spans[size] ?? [];
    const [first = [], middle = [], last = []] = digits(lines, cols);
    const centre = Math.floor(lines.length / 2);

    expect(first).toEqual(last);
    expect(middle[centre]).toMatch(/^#+ +#+$/);
    expect(first.at(-1)).toMatch(/^ +#+ +$/);
  });

  it('reads 500 as a five followed by the same two zeros', () => {
    const lines = served(<WaterNumber code="500" />).spans[size] ?? [];
    const [five = [], second = [], third = []] = digits(lines, cols);
    const zero = digits(served(<WaterNumber code="404" />).spans[size] ?? [], cols)[1];

    expect(second).toEqual(third);
    expect(second).toEqual(zero);
    expect((five[0] ?? '').replace(/ /g, '').length).toBeGreaterThan(cols - 2);
    expect(five[Math.floor(lines.length / 4)]).toMatch(/^#+ +$/);
  });
});
