import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Page, panel, setup } from '@/__tests__/helpers/SectionNavigation.setup';
import { SCROLL_LOCK_ATTRIBUTE } from '@/lib/dom/events';
import { setupUser } from '@/tests/support/user';

describe('the section menu at native focus changes', () => {
  setup();
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('locks the page before the browser moves focus into the dialog', async () => {
    const user = setupUser();
    render(<Page />);
    const dialog = panel() as HTMLDialogElement;
    const show = dialog.showModal.bind(dialog);
    let locked = false;
    vi.spyOn(dialog, 'showModal').mockImplementation(() => {
      locked = document.documentElement.hasAttribute(SCROLL_LOCK_ATTRIBUTE);
      show();
    });
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(locked).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('releases the page if the browser refuses the modal', async () => {
    const user = setupUser();
    render(<Page />);
    const dialog = panel() as HTMLDialogElement;
    const failure = new DOMException('Cannot open dialog', 'InvalidStateError');
    vi.spyOn(dialog, 'showModal').mockImplementation(() => {
      throw failure;
    });
    await expect(user.click(screen.getByRole('button', { name: 'open' }))).rejects.toThrow(failure);
    expect(document.documentElement.hasAttribute(SCROLL_LOCK_ATTRIBUTE)).toBe(false);
  });

  it('makes the fading controls inert before native focus returns to the opener', async () => {
    const user = setupUser();
    render(<Page />);
    const trigger = screen.getByRole('button', { name: 'open' });
    await user.click(trigger);
    const dialog = panel() as HTMLDialogElement;
    const close = dialog.close.bind(dialog);
    let inert = false;
    vi.spyOn(dialog, 'close').mockImplementation(() => {
      inert = dialog.inert;
      close();
    });
    await user.keyboard('{Escape}');
    expect(inert).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });
});
