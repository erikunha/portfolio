import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WaterCanvasLazy } from './WaterCanvasLazy.client';

afterEach(() => vi.restoreAllMocks());

describe('the water canvas when it fails to start', () => {
  it('keeps the rest of the error screen standing', async () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('no canvas here');
    });

    const view = render(
      <main>
        <p>the way out</p>
        <WaterCanvasLazy broken={false} />
      </main>,
    );

    await waitFor(() => expect(context).toHaveBeenCalled());
    expect(view.getByText('the way out')).toBeInTheDocument();
    expect(document.getElementsByTagName('canvas')).toHaveLength(1);
  });
});
