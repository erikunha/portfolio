import { act, render, screen } from '@testing-library/react';
import { lazy, Suspense } from 'react';
import { describe, expect, it, vi } from 'vitest';

const COLD_IMPORT_MS = 1500;

function SlowIsland() {
  return <p>ready</p>;
}

describe('shared Testing Library setup', () => {
  it('waits for a lazy island whose first import takes longer than one second', async () => {
    vi.useFakeTimers();
    try {
      const module = Promise.withResolvers<{ default: typeof SlowIsland }>();
      const SlowIslandLazy = lazy(() => module.promise);
      render(
        <Suspense fallback={<p>loading</p>}>
          <SlowIslandLazy />
        </Suspense>,
      );
      expect(screen.getByText('loading')).toBeVisible();
      const ready = screen.findByText('ready');
      setTimeout(() => module.resolve({ default: SlowIsland }), COLD_IMPORT_MS);
      await act(() => vi.advanceTimersByTimeAsync(COLD_IMPORT_MS));
      await vi.advanceTimersByTimeAsync(0);
      expect(await ready).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });
});
