import { render, screen } from '@testing-library/react';
import { lazy, Suspense } from 'react';
import { describe, expect, it } from 'vitest';

const COLD_IMPORT_MS = 1500;

function SlowIsland() {
  return <p data-testid="slow-island">ready</p>;
}

const SlowIslandLazy = lazy(
  () =>
    new Promise<{ default: typeof SlowIsland }>((resolve) => {
      setTimeout(() => resolve({ default: SlowIsland }), COLD_IMPORT_MS);
    }),
);

describe('shared Testing Library setup', () => {
  it('waits for a lazy island whose first import takes longer than one second', async () => {
    render(
      <Suspense fallback={<p>loading</p>}>
        <SlowIslandLazy />
      </Suspense>,
    );
    expect(await screen.findByTestId('slow-island')).toHaveTextContent('ready');
  });
});
