import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';

vi.mock('@/lib/motion/motion', () => ({
  readMotion: () => true,
}));

describe('RoleTyper: animation loop', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
  });

  afterEach(() => {
    mounted?.unmount();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function render() {
    const { RoleTyper } = await import('@/features/home/about/ui/RoleTyper/RoleTyper.client');
    mounted = await mountClient(createElement(RoleTyper, { role: 'Senior' }));
    return mounted.container;
  }

  it('renders the animated pill span (aria-hidden) on mount', async () => {
    const container = await render();
    const pill = container.querySelector('[aria-hidden="true"]');
    expect(pill).not.toBeNull();
  });

  it('advances the typing loop: pill text grows as timer ticks advance', async () => {
    const container = await render();
    const pill = container.querySelector('[aria-hidden="true"]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 7);
    });
    expect(pill?.textContent).toBe('[Senior]');
  });

  it('types out the full word "Senior" in the pill', async () => {
    const container = await render();
    const pill = container.querySelector('[aria-hidden="true"]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 6);
    });
    expect(pill?.textContent).toBe('[Senior]');
  });

  it('updates the live region only when a full role is completed', async () => {
    const container = await render();
    const liveRegion = container.querySelector('[role="status"]');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 8);
    });
    expect(liveRegion?.textContent).toBe('Senior');
  });

  it('holds the typed role instead of erasing it', async () => {
    const container = await render();
    const pill = container.querySelector('[aria-hidden="true"]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 6 + 2000 + 40 + 40);
    });
    expect(pill?.textContent, 'the badge holds the typed role instead of erasing itself').toBe(
      '[Senior]',
    );
  });

  it('never types a second role', async () => {
    const container = await render();
    const pill = container.querySelector('[aria-hidden="true"]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(480 + 2000 + 240 + 300 + 80 * 5 + 200);
    });
    expect(pill?.textContent, 'the role vocabulary is one word, so no other role is typed').toBe(
      '[Senior]',
    );
  });

  it('halts typing when motion is switched off and resumes when switched on', async () => {
    const container = await render();
    const pill = container.querySelector('[aria-hidden="true"]');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 3);
    });
    window.dispatchEvent(new CustomEvent('motionchange', { detail: { on: false } }));
    const frozen = pill?.textContent;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(pill?.textContent).toBe(frozen);
    window.dispatchEvent(new CustomEvent('motionchange', { detail: { on: true } }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 2);
    });
    expect(pill?.textContent).not.toBe(frozen);
  });

  it('stops mutating DOM after unmount (cleanup cancels animation)', async () => {
    const container = await render();
    const pill = container.querySelector('[aria-hidden="true"]');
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
    vi.resetModules();
  });

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
  });

  it('does not start the tick loop when readMotion returns false', async () => {
    vi.doMock('@/lib/motion/motion', () => ({ readMotion: () => false }));
    const { RoleTyper } = await import('@/features/home/about/ui/RoleTyper/RoleTyper.client');
    mounted = await mountClient(createElement(RoleTyper, { role: 'Senior' }));
    const container = mounted.container;
    const pill = container.querySelector('[aria-hidden="true"]');
    expect(pill?.textContent).toBe('[Senior]');
  });

  it('starts typing when motion is enabled after mounting with motion off', async () => {
    vi.useFakeTimers();
    vi.doMock('@/lib/motion/motion', () => ({ readMotion: () => false }));
    const { RoleTyper } = await import('@/features/home/about/ui/RoleTyper/RoleTyper.client');
    mounted = await mountClient(createElement(RoleTyper, { role: 'Senior' }));
    const pill = mounted.container.querySelector('[aria-hidden="true"]');
    expect(pill?.textContent).toBe('[Senior]');
    window.dispatchEvent(new CustomEvent('motionchange', { detail: { on: true } }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80 * 2);
    });
    expect(pill?.textContent).toBe('[Sen]');
    vi.useRealTimers();
  });
});
