import { render, screen, waitFor } from '@testing-library/react';
import { lazy } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LazyIsland } from './LazyIsland.client';

describe('LazyIsland', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows the loading state while the island suspends and an alert when it fails', async () => {
    const Broken = lazy(() => Promise.reject(new Error('chunk failed')));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <LazyIsland loading={<span data-testid="loading">loading</span>}>
        <Broken />
      </LazyIsland>,
    );
    expect(screen.getByTestId('loading')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
  });
});
