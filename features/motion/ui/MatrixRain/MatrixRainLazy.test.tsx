import { act, createElement } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRainTheme, declareRainTheme } from '@/features/motion/testing/rain-theme';
import { MatrixRainLazy } from './MatrixRainLazy.client';

const OPACITY = 0.5;
const element = createElement(MatrixRainLazy, { style: { opacity: OPACITY } });

describe('MatrixRainLazy', () => {
  const container = document.createElement('div');

  beforeEach(() => {
    declareRainTheme();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    container.replaceChildren();
    clearRainTheme();
    vi.restoreAllMocks();
  });

  it('puts nothing of the rain in the server markup', () => {
    expect(renderToString(element)).not.toContain('<canvas');
  });

  it('draws the rain with its props after a hydration that reports no error', async () => {
    container.innerHTML = renderToString(element);
    const recovered: unknown[] = [];

    const root = await act(async () =>
      hydrateRoot(container, element, {
        onRecoverableError: (error) => recovered.push(error),
      }),
    );

    await act(async () => {
      await vi.dynamicImportSettled();
    });

    expect(container.innerHTML).toContain('<canvas');
    expect(container.innerHTML).toContain(`opacity: ${OPACITY}`);
    expect(recovered).toEqual([]);
    act(() => root.unmount());
  });
});
