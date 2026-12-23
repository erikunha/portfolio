import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountClient } from '@/__tests__/helpers/render';
import { applyMotion } from '@/lib/motion/motion';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { RoleTyper } from './RoleTyper.client';

const ROLE = 'Senior';
const FULL_PILL = `[${ROLE}]`;
const FIRST_STEP_MS = 160;
const SETTLE_MS = 5000;
const PRERENDERING_CHANGE = 'prerenderingchange';

function setPrerendering(value: boolean) {
  Object.defineProperty(document, 'prerendering', { configurable: true, get: () => value });
}

async function activate() {
  await act(async () => {
    setPrerendering(false);
    document.dispatchEvent(new Event(PRERENDERING_CHANGE));
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('RoleTyper while the page is prerendered', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.setItem(MOTION_STORAGE_KEY, MOTION_CHOICE.on);
    setPrerendering(true);
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'prerendering');
    vi.useRealTimers();
    localStorage.removeItem(MOTION_STORAGE_KEY);
    delete document.body.dataset.motion;
  });

  it('leaves the pill untouched until activation, then types the role', async () => {
    const mounted = await mountClient(<RoleTyper role={ROLE} />);
    const pill = mounted.container.querySelector('[data-role-pill]');

    await advance(FIRST_STEP_MS);
    expect(pill?.textContent, 'no character is typed while unseen').toBe(FULL_PILL);
    expect(vi.getTimerCount(), 'no typing timer is armed while unseen').toBe(0);

    await activate();
    await advance(FIRST_STEP_MS);
    expect(pill?.textContent, 'typing is under way after activation').not.toBe(FULL_PILL);

    await advance(SETTLE_MS);
    expect(pill?.textContent).toBe(FULL_PILL);

    mounted.unmount();
  });

  it('does not start typing when MOTION is switched on before activation', async () => {
    localStorage.setItem(MOTION_STORAGE_KEY, MOTION_CHOICE.off);
    const mounted = await mountClient(<RoleTyper role={ROLE} />);
    const pill = mounted.container.querySelector('[data-role-pill]');

    await act(async () => {
      applyMotion(true);
    });
    await advance(FIRST_STEP_MS);
    expect(pill?.textContent).toBe(FULL_PILL);
    expect(vi.getTimerCount()).toBe(0);

    await activate();
    await advance(FIRST_STEP_MS);
    expect(pill?.textContent, 'the switch made while unseen still takes effect').not.toBe(
      FULL_PILL,
    );

    mounted.unmount();
  });

  it('starts nothing when the page is torn down before activation', async () => {
    const mounted = await mountClient(<RoleTyper role={ROLE} />);
    mounted.unmount();

    await activate();
    await advance(FIRST_STEP_MS);
    expect(vi.getTimerCount()).toBe(0);
  });
});
