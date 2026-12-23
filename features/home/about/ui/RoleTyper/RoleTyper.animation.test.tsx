import { getByRole } from '@testing-library/react';
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';

import { applyMotion } from '@/lib/motion/motion';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { RoleTyper } from './RoleTyper.client';

describe('RoleTyper: animation loop', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    localStorage.setItem(MOTION_STORAGE_KEY, MOTION_CHOICE.on);
    vi.useFakeTimers();
  });

  afterEach(() => {
    mounted?.unmount();
    vi.useRealTimers();
    localStorage.removeItem(MOTION_STORAGE_KEY);
    delete document.body.dataset.motion;
  });

  async function render() {
    mounted = await mountClient(createElement(RoleTyper, { role: 'Senior' }));
    return mounted.container;
  }

  it('renders the animated pill span (aria-hidden) on mount', async () => {
    const container = await render();
    const pill = container.querySelector('[data-role-pill]');
    expect(pill).not.toBeNull();
    expect(pill).toHaveAttribute('aria-hidden', 'true');
  });

  it('advances the typing loop: pill text grows as timer ticks advance', async () => {
    const container = await render();
    const pill = container.querySelector('[data-role-pill]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 7);
    });
    expect(pill?.textContent).toBe('[Senior]');
  });

  it('types out the full word "Senior" in the pill', async () => {
    const container = await render();
    const pill = container.querySelector('[data-role-pill]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 6);
    });
    expect(pill?.textContent).toBe('[Senior]');
  });

  it('updates the live region only when a full role is completed', async () => {
    const container = await render();
    const liveRegion = getByRole(container, 'status');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 8);
    });
    expect(liveRegion?.textContent).toBe('Senior');
  });

  it('holds the typed role instead of erasing it', async () => {
    const container = await render();
    const pill = container.querySelector('[data-role-pill]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 6 + 2000 + 40 + 40);
    });
    expect(pill?.textContent, 'the badge holds the typed role instead of erasing itself').toBe(
      '[Senior]',
    );
  });

  it('never types a second role', async () => {
    const container = await render();
    const pill = container.querySelector('[data-role-pill]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(480 + 2000 + 240 + 300 + 80 * 5 + 200);
    });
    expect(pill?.textContent, 'the role vocabulary is one word, so no other role is typed').toBe(
      '[Senior]',
    );
  });

  it('halts typing when motion is switched off and resumes when switched on', async () => {
    const container = await render();
    const pill = container.querySelector('[data-role-pill]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 3);
    });
    applyMotion(false);
    const frozen = pill?.textContent;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(pill?.textContent).toBe(frozen);
    applyMotion(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 2);
    });
    expect(pill?.textContent).not.toBe(frozen);
  });

  it('stops mutating DOM after unmount (cleanup cancels animation)', async () => {
    const container = await render();
    const pill = container.querySelector('[data-role-pill]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 3);
    });
    const textAfterPartial = pill?.textContent;

    mounted.unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(pill?.textContent).toBe(textAfterPartial);
  });
});

describe('RoleTyper: motion off (no animation)', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    localStorage.setItem(MOTION_STORAGE_KEY, MOTION_CHOICE.off);
    vi.useFakeTimers();
  });

  afterEach(() => {
    mounted?.unmount();
    vi.useRealTimers();
    localStorage.removeItem(MOTION_STORAGE_KEY);
    delete document.body.dataset.motion;
  });

  it('does not start the tick loop when readMotion returns false', async () => {
    mounted = await mountClient(createElement(RoleTyper, { role: 'Senior' }));
    const container = mounted.container;
    const pill = container.querySelector('[data-role-pill]');
    expect(pill?.textContent).toBe('[Senior]');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts typing when motion is enabled after mounting with motion off', async () => {
    mounted = await mountClient(createElement(RoleTyper, { role: 'Senior' }));
    const pill = mounted.container.querySelector('[data-role-pill]');
    expect(pill?.textContent).toBe('[Senior]');
    applyMotion(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 2);
    });
    expect(pill?.textContent).toBe('[Sen]');
  });
});
