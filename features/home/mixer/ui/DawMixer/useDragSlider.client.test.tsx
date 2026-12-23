import { getByRole } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { fire, type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { type DragSliderConfig, useDragSlider } from './useDragSlider.client';

type Harness = Partial<DragSliderConfig> & { live: { value: number } };

function Slider(props: Harness) {
  const { live, ...overrides } = props;
  const handlers = useDragSlider({
    read: () => live.value,
    apply: (value) => {
      live.value = value;
    },
    valueAt: (event) => event.clientX,
    applyOnDown: true,
    keys: { min: 0, max: 100, step: 5 },
    ...overrides,
  });
  return createElement('div', {
    role: 'slider',
    'aria-label': 'Test slider',
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': live.value,
    ...handlers,
  });
}

let mounted: MountedClient;
afterEach(() => mounted?.unmount());

async function mount(props: Harness): Promise<HTMLElement> {
  mounted = await mountClient(createElement(Slider, props));
  return getByRole(mounted.container, 'slider', { name: 'Test slider' });
}

const pointer = (type: string, clientX: number, clientY = 0) =>
  new PointerEvent(type, { clientX, clientY, bubbles: true, pointerId: 1 });

describe('useDragSlider', () => {
  it('survives a refused pointer capture and still drags', async () => {
    const live = { value: 10 };
    const el = await mount({ live });
    el.setPointerCapture = () => {
      throw new Error('NotFoundError');
    };
    fire(el, pointer('pointerdown', 40));
    fire(el, pointer('pointermove', 60));
    expect(live.value).toBe(60);
  });

  it('restores the pre-drag value when the gesture is cancelled', async () => {
    const live = { value: 10 };
    const el = await mount({ live });
    fire(el, pointer('pointerdown', 40));
    fire(el, pointer('pointermove', 90));
    fire(el, pointer('pointercancel', 90));
    expect(live.value).toBe(10);
  });

  it('ignores moves and cancels when no drag is active', async () => {
    const live = { value: 10 };
    const el = await mount({ live });
    fire(el, pointer('pointermove', 70));
    fire(el, pointer('pointercancel', 70));
    fire(el, pointer('pointerup', 70));
    expect(live.value).toBe(10);
  });

  it('applies the release point', async () => {
    const live = { value: 10 };
    const el = await mount({ live });
    fire(el, pointer('pointerdown', 40));
    fire(el, pointer('pointermove', 60));
    fire(el, pointer('pointerup', 80));
    expect(live.value).toBe(80);
  });

  it('does not move the value on press when applyOnDown is false', async () => {
    const live = { value: 10 };
    const el = await mount({ live, applyOnDown: false });
    fire(el, pointer('pointerdown', 40));
    expect(live.value).toBe(10);
  });

  it('steps by key, normalizes, and ignores keys during a drag', async () => {
    const live = { value: 10 };
    const el = await mount({ live, normalizeKey: (value) => Math.round(value / 10) * 10 });
    fire(el, new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(live.value).toBe(20);
    fire(el, pointer('pointerdown', 50));
    fire(el, new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(live.value).toBe(50);
  });
});
