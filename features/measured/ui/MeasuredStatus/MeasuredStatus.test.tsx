import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MeasuredStatus } from './MeasuredStatus';

const RESERVE = ['loading…', 'Eval pending. No results are available yet.', 'unavailable'];
const reservedRoom = (container: HTMLElement) =>
  (container.firstElementChild as HTMLElement).getAttribute('data-reserve');

describe('MeasuredStatus', () => {
  it('reserves the room of the longest message whichever message is shown', () => {
    const { container, rerender } = render(
      <MeasuredStatus message="loading…" live reserve={RESERVE} />,
    );
    expect(reservedRoom(container)).toBe(RESERVE[1]);

    rerender(<MeasuredStatus message={null} live reserve={RESERVE} />);
    expect(reservedRoom(container)).toBe(RESERVE[1]);
    expect(screen.queryByText('loading…')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('announces a live message through a polite status role and leaves a silent one plain', () => {
    const { rerender } = render(<MeasuredStatus message="loading…" live reserve={RESERVE} />);
    expect(screen.getByRole('status').textContent).toBe('loading…');

    rerender(<MeasuredStatus message="timestamp unavailable" live={false} reserve={RESERVE} />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('timestamp unavailable').hasAttribute('role')).toBe(false);
  });
});
