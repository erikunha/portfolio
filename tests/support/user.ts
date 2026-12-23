import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

export function setupUser(): ReturnType<typeof userEvent.setup> {
  return vi.isFakeTimers()
    ? userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    : userEvent.setup();
}
