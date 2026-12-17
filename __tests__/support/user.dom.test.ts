import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupUser } from '@/tests/support/user';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function mount(): { button: HTMLButtonElement; input: HTMLInputElement } {
  const button = document.createElement('button');
  const input = document.createElement('input');
  document.body.append(button, input);
  return { button, input };
}

describe('the shared user helper', () => {
  it('clicks, types and presses keys with real timers', async () => {
    const { button, input } = mount();
    const clicks = vi.fn();
    button.addEventListener('click', clicks);
    const user = setupUser();

    await user.click(button);
    await user.type(input, 'abc');
    await user.keyboard('{Enter}');

    expect(clicks).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('abc');
  });

  it('does not hang under fake timers', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
    const { button, input } = mount();
    const clicks = vi.fn();
    button.addEventListener('click', clicks);
    const user = setupUser();

    await user.click(button);
    await user.type(input, 'xy');
    await user.keyboard('z');

    expect(clicks).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('xyz');
  });
});
