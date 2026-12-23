import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { setupUser } from '@/tests/support/user';
import { NavProgress } from './NavProgress.client';

const RUN_MS = 300;
const JUST_BEFORE_END_MS = RUN_MS - 1;

function bar(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('.links-progress');
  expect(el).not.toBeNull();
  return el as HTMLElement;
}

function appendTo(parent: HTMLElement, html: string): void {
  parent.insertAdjacentHTML('beforeend', html);
}

describe('NavProgress', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    document.body.replaceChildren();
  });

  it('renders an idle bar hidden from assistive technology', () => {
    const { container } = render(<NavProgress />);

    expect(bar(container).getAttribute('data-running')).toBe('false');
    expect(bar(container).getAttribute('aria-hidden')).toBe('true');
  });

  it('runs for 300 ms after a click on an outbound link, then goes idle', async () => {
    const user = setupUser();
    const { container } = render(<NavProgress />);
    appendTo(document.body, '<a data-outbound href="https://example.test">x</a>');

    await user.click(screen.getByRole('link', { name: 'x' }));
    expect(bar(container).getAttribute('data-running')).toBe('true');

    act(() => {
      vi.advanceTimersByTime(JUST_BEFORE_END_MS);
    });
    expect(bar(container).getAttribute('data-running')).toBe('true');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(bar(container).getAttribute('data-running')).toBe('false');
  });

  it('runs for a click on an element inside an outbound link', async () => {
    const user = setupUser();
    const { container } = render(<NavProgress />);
    appendTo(document.body, '<a data-outbound href="https://example.test"><span>x</span></a>');

    await user.click(screen.getByText('x'));

    expect(bar(container).getAttribute('data-running')).toBe('true');
  });

  it('restarts the 300 ms run on a second click', async () => {
    const user = setupUser();
    const { container } = render(<NavProgress />);
    appendTo(document.body, '<a data-outbound href="https://example.test">x</a>');

    await user.click(screen.getByRole('link', { name: 'x' }));
    act(() => {
      vi.advanceTimersByTime(RUN_MS - 100);
    });
    await user.click(screen.getByRole('link', { name: 'x' }));
    act(() => {
      vi.advanceTimersByTime(RUN_MS - 100);
    });

    expect(bar(container).getAttribute('data-running')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(bar(container).getAttribute('data-running')).toBe('false');
  });

  it('ignores a click on a link that is not outbound', async () => {
    const user = setupUser();
    const { container } = render(<NavProgress />);
    appendTo(document.body, '<a href="/links">x</a>');

    await user.click(screen.getByRole('link', { name: 'x' }));

    expect(bar(container).getAttribute('data-running')).toBe('false');
  });

  it('ignores a click whose target is not an element', () => {
    const { container } = render(<NavProgress />);

    document.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(bar(container).getAttribute('data-running')).toBe('false');
  });

  it('stays idle while the MOTION switch is off', async () => {
    const user = setupUser();
    localStorage.setItem(MOTION_STORAGE_KEY, MOTION_CHOICE.off);
    const { container } = render(<NavProgress />);
    appendTo(document.body, '<a data-outbound href="https://example.test">x</a>');

    await user.click(screen.getByRole('link', { name: 'x' }));

    expect(bar(container).getAttribute('data-running')).toBe('false');
  });

  it('removes its click listener on unmount', async () => {
    const user = setupUser();
    const removeSpy = vi.spyOn(document, 'removeEventListener');
    const { unmount } = render(<NavProgress />);
    appendTo(document.body, '<a data-outbound href="https://example.test">x</a>');

    await user.click(screen.getByRole('link', { name: 'x' }));
    unmount();

    expect(removeSpy).toHaveBeenCalledWith('click', expect.any(Function));
  });
});
