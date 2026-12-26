import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupUser } from '@/tests/support/user';
import { CopyLinkButton } from './CopyLinkButton.client';

const PAGE_URL = 'https://www.erikunha.dev/links';

function renderButton() {
  return render(
    <CopyLinkButton
      url={PAGE_URL}
      hostLabel="erikunha.dev/links"
      idleLabel="copiar link"
      doneLabel="copied ✓"
      failedLabel="copy failed"
      failedMessage="Copy failed. Copy the address from the browser bar."
    />,
  );
}

describe('CopyLinkButton', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('wears the shared line classes and keeps its status region outside the button', () => {
    renderButton();
    const button = screen.getByRole('button', { name: /copiar link/ });
    expect(button?.classList.contains('links-line')).toBe(true);
    expect(button?.querySelector('.links-line-glyph')).not.toBeNull();
    expect(button?.querySelector('.links-line-host')?.textContent).toBe('erikunha.dev/links');
    expect(within(button).queryByRole('status', { hidden: true })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('writes the page url to the clipboard on click', async () => {
    const user = setupUser();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText);

    renderButton();
    await user.click(screen.getByRole('button', { name: /copiar link/ }));

    expect(writeText).toHaveBeenCalledWith(PAGE_URL);
  });

  it('announces the copy through a status region, not colour alone', async () => {
    const user = setupUser();
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    renderButton();
    expect(screen.getByRole('status').textContent).toBe('');

    await user.click(screen.getByRole('button', { name: /copiar link/ }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('copied ✓'));
  });

  it('keeps the status region outside the button and names the button by its visible text', () => {
    renderButton();
    const button = screen.getByRole('button', { name: /copiar link/ });
    expect(within(button).queryByRole('status', { hidden: true })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(
      button?.hasAttribute('aria-label'),
      'WCAG 2.5.3: an aria-label hides the visible label and host from the name, so the visible text names the button',
    ).toBe(false);
    expect(button).toHaveAccessibleName(/copiar link/);
  });

  it('returns to the idle label so a second copy is discoverable', async () => {
    const user = setupUser();
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    renderButton();
    await user.click(screen.getByRole('button', { name: /copiar link/ }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('copied ✓'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.getByRole('button', { name: /copiar link/ })).toBeVisible();
  });

  it.each([
    ['idle', 'copiar link'],
    ['copied', '$ copied ✓'],
  ])('shows one visible label at a time (%s)', async (state, expected) => {
    const user = setupUser();
    vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);

    renderButton();
    if (state === 'copied') await user.click(screen.getByRole('button', { name: /copiar link/ }));
    const button = await screen.findByRole('button', {
      name: new RegExp(expected.replace('$ ', '')),
    });
    expect(within(button).getByText(expected)).toBeVisible();
  });

  it('reports a denied clipboard instead of failing silently, then recovers', async () => {
    const user = setupUser();
    const writeText = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText);

    renderButton();
    await user.click(screen.getByRole('button', { name: /copiar link/ }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'Copy failed. Copy the address from the browser bar.',
      ),
    );
    expect(
      within(screen.getByRole('button', { name: /copy failed/ })).getByText('$ copy failed'),
    ).toBeVisible();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    expect(screen.getByRole('status').textContent).toBe('');
  });
  it('reports a missing clipboard API (insecure context) as a failed copy', async () => {
    const user = setupUser();
    vi.stubGlobal('navigator', {});

    renderButton();
    await user.click(screen.getByRole('button', { name: /copiar link/ }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe(
        'Copy failed. Copy the address from the browser bar.',
      ),
    );
  });
});
