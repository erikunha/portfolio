import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMatchMedia } from '@/tests/support/match-media';
import { TaglineTyper } from './TaglineTyper.client';

const PHRASES = ['Senior Software Engineer'];

function setTabHidden(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
}

function renderTyping() {
  const { container } = render(<TaglineTyper phrases={PHRASES} />);
  const visible = container.querySelector('[aria-hidden="true"]');
  vi.advanceTimersByTime(210);
  expect(visible?.textContent).toBe('Seni');
  return visible;
}

describe('TaglineTyper in a hidden tab', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    localStorage.setItem('erik.motion', 'on');
    installMatchMedia(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('stops typing while the tab is hidden and goes on from there when it is visible', () => {
    const visible = renderTyping();

    setTabHidden(true);
    vi.advanceTimersByTime(5_000);
    expect(visible?.textContent).toBe('Seni');

    setTabHidden(false);
    expect(visible?.textContent).toBe('Senio');
    vi.advanceTimersByTime(70);
    expect(visible?.textContent).toBe('Senior');

    setTabHidden(false);
    expect(visible?.textContent).toBe('Senior');
  });

  it('stops listening to the tab on unmount', () => {
    const removed = vi.spyOn(document, 'removeEventListener');
    const { unmount } = render(<TaglineTyper phrases={PHRASES} />);

    unmount();

    expect(removed).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

  it('keeps one loop when the tab turns visible without having paused it', () => {
    const visible = renderTyping();

    setTabHidden(false);
    expect(visible?.textContent).toBe('Seni');
    vi.advanceTimersByTime(70);
    expect(visible?.textContent).toBe('Senio');
  });
});
