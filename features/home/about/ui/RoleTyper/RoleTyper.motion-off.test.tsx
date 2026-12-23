import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountClient } from '@/__tests__/helpers/render';
import { applyMotion } from '@/lib/motion/motion';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { RoleTyper } from './RoleTyper.client';

const ROLE = 'Senior';
const TYPED_MS = 160;

describe('RoleTyper: MOTION switched off while typing', () => {
  beforeEach(() => {
    localStorage.setItem(MOTION_STORAGE_KEY, MOTION_CHOICE.on);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.removeItem(MOTION_STORAGE_KEY);
    delete document.body.dataset.motion;
  });

  it('shows the full role at once instead of freezing on a partial word', async () => {
    const mounted = await mountClient(<RoleTyper role={ROLE} />);
    const pill = mounted.container.querySelector('[data-role-pill]');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(TYPED_MS);
    });
    expect(pill?.textContent, 'typing is under way').not.toBe(`[${ROLE}]`);

    await act(async () => {
      applyMotion(false);
    });
    expect(pill?.textContent).toBe(`[${ROLE}]`);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(pill?.textContent, 'the stopped typer must not rewrite the pill').toBe(`[${ROLE}]`);

    mounted.unmount();
  });
});
