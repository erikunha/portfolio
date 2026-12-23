import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LOCALE, navLink, Page, panel, setup } from '@/__tests__/helpers/SectionNavigation.setup';
import { NAVIGATION } from '@/content/navigation';
import { setupUser } from '@/tests/support/user';

describe('SectionNavigation', () => {
  const fixture = setup();

  describe('drawer', () => {
    async function open(user: ReturnType<typeof setupUser>) {
      const trigger = screen.getByRole('button', { name: 'open' });
      await user.click(trigger);
      return trigger;
    }

    it('is a closed dialog, out of the accessibility tree, until opened', () => {
      render(<Page />);
      expect(screen.queryByRole('dialog', { name: 'Section menu' })).toBeNull();
      expect(panel().tagName).toBe('DIALOG');
      expect((panel() as HTMLDialogElement).open).toBe(false);
      expect(panel().classList.contains('is-open')).toBe(false);
    });

    it('opens as a modal dialog and focuses the current destination', async () => {
      const user = setupUser();
      render(<Page />);
      await open(user);
      expect(screen.getByRole('dialog', { name: 'Section menu' })).toBe(panel());
      expect((panel() as HTMLDialogElement).open).toBe(true);
      expect(
        document.activeElement,
        'focus lands on the destination marked current, so the drawer announces where it opened',
      ).toBe(navLink('Home'));
    });

    it('closes on Escape, restores the background and returns focus to the trigger', async () => {
      const user = setupUser();
      render(<Page />);
      const trigger = await open(user);
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog', { name: 'Section menu' })).toBeNull();
      expect((panel() as HTMLDialogElement).open).toBe(false);
      expect(document.activeElement).toBe(trigger);
    });

    it('returns focus to a rendered menu trigger when the trigger that opened the drawer is gone', async () => {
      const user = setupUser();
      render(<Page withMenuTrigger />);
      const trigger = screen.getByRole('button', { name: 'open' });
      await user.click(trigger);
      trigger.style.display = 'none';

      await user.keyboard('{Escape}');

      expect(
        document.activeElement,
        'focus must land on a rendered menu trigger when the element that opened the drawer is not rendered',
      ).toBe(screen.getByRole('button', { name: NAVIGATION[LOCALE].copy.openMenu }));
    });

    it('closes from the close control and from a click on the backdrop', async () => {
      const user = setupUser();
      render(<Page />);
      const trigger = await open(user);
      const closeControl = screen.getByRole('button', { name: 'Close menu' });
      expect(closeControl.textContent).toBe('[ X ]');
      await user.click(closeControl);
      expect(panel().classList.contains('is-open')).toBe(false);
      expect(screen.queryByRole('dialog', { name: 'Section menu' })).toBeNull();
      expect(document.activeElement).toBe(trigger);
      await open(user);
      await user.click(screen.getByRole('dialog', { name: 'Section menu' }));
      expect(panel().classList.contains('is-open')).toBe(false);
      expect(screen.queryByRole('dialog', { name: 'Section menu' })).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });

    it('keeps Tab and Shift+Tab inside the drawer', async () => {
      const user = setupUser();
      render(<Page />);
      await open(user);
      const close = screen.getByRole('button', { name: 'Close menu' });
      const controls = panel().querySelectorAll<HTMLElement>('a[href], button');
      const last = controls[controls.length - 1] as HTMLElement;
      last.focus();
      const prevented: boolean[] = [];
      const record = (event: KeyboardEvent) => prevented.push(event.defaultPrevented);
      document.addEventListener('keydown', record);
      try {
        await user.tab();
        expect(prevented.at(-1)).toBe(true);
        expect(document.activeElement).toBe(close);
        await user.tab({ shift: true });
        expect(prevented.at(-1)).toBe(true);
      } finally {
        document.removeEventListener('keydown', record);
      }
      expect(document.activeElement).toBe(last);
    });

    it('lets Tab move normally between inner controls', async () => {
      const user = setupUser();
      render(<Page />);
      await open(user);
      navLink('About').focus();
      const prevented: boolean[] = [];
      const record = (event: KeyboardEvent) => prevented.push(event.defaultPrevented);
      document.addEventListener('keydown', record);
      try {
        await user.tab();
        expect(prevented).toEqual([false]);
      } finally {
        document.removeEventListener('keydown', record);
      }
    });

    it('closes after a destination is chosen and focuses it instead of the trigger', async () => {
      const user = setupUser();
      render(<Page />);
      await open(user);
      await user.click(navLink('Projects'));
      expect(panel().classList.contains('is-open')).toBe(false);
      expect(screen.queryByRole('dialog', { name: 'Section menu' })).toBeNull();
      expect(document.querySelectorAll('[inert]')).toHaveLength(0);
      expect(fixture.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
      expect(document.activeElement).toBe(document.getElementById('sec-projects'));
    });

    it('locks page scrolling while open and releases it on every way out', async () => {
      const user = setupUser();
      const root = document.documentElement;
      const view = render(<Page />);
      expect(root.hasAttribute('data-scroll-locked')).toBe(false);
      await open(user);
      expect(root.hasAttribute('data-scroll-locked')).toBe(true);
      await user.keyboard('{Escape}');
      expect(root.hasAttribute('data-scroll-locked')).toBe(false);
      await open(user);
      await user.click(navLink('Projects'));
      expect(root.hasAttribute('data-scroll-locked')).toBe(false);
      await open(user);
      expect(root.hasAttribute('data-scroll-locked')).toBe(true);
      view.unmount();
      expect(root.hasAttribute('data-scroll-locked')).toBe(false);
    });

    it('unlocks the page before jumping to the chosen destination', async () => {
      const user = setupUser();
      render(<Page />);
      await open(user);
      let lockedDuringJump: boolean | undefined;
      fixture.scrollIntoView.mockImplementation(() => {
        lockedDuringJump = document.documentElement.hasAttribute('data-scroll-locked');
      });
      await user.click(navLink('Projects'));
      expect(lockedDuringJump).toBe(false);
    });

    it('releases the background when unmounted while open', async () => {
      const user = setupUser();
      const view = render(<Page />);
      await open(user);
      view.unmount();
      expect(document.querySelectorAll('[inert]')).toHaveLength(0);
    });
  });
});
