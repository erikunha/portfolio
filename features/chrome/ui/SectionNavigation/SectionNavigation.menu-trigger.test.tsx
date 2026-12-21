import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LOCALE, MenuPage, panel, setup } from '@/__tests__/helpers/SectionNavigation.setup';
import { NAVIGATION } from '@/content/navigation';
import { setupUser } from '@/tests/support/user';
import { DRAWER_ID } from './';

describe('SectionNavigation', () => {
  setup();

  describe('menu trigger', () => {
    function menuButton() {
      return screen.getByRole('button', { name: NAVIGATION[LOCALE].copy.openMenu });
    }

    it('names the drawer it controls and reports it closed', () => {
      render(<MenuPage />);
      const button = menuButton();
      expect(button.getAttribute('aria-expanded'), 'trigger must report closed state').toBe(
        'false',
      );
      expect(button.getAttribute('aria-controls')).toBe(DRAWER_ID);
      expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    });

    it('is the menu icon alone: no INDEX label and no position counter', () => {
      render(<MenuPage />);
      const button = menuButton();
      expect(button.textContent, 'the trigger carries no visible text').toBe('');
      expect(button.querySelector('.menu-trigger-pos')).toBeNull();
      expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    });

    it('keeps one accessible name while the drawer is open and closed', async () => {
      render(<MenuPage />);
      const button = menuButton();
      expect(button.getAttribute('aria-label')).toBe(NAVIGATION[LOCALE].copy.openMenu);
      const user = setupUser();
      await user.click(button);
      expect(button.getAttribute('aria-label')).toBe(NAVIGATION[LOCALE].copy.openMenu);
      expect(button.getAttribute('aria-expanded')).toBe('true');
    });

    it('opens the modal drawer, focuses the current item and returns focus on Escape', async () => {
      render(<MenuPage />);
      const button = menuButton();
      const user = setupUser();
      await user.click(button);
      expect(button.getAttribute('aria-expanded')).toBe('true');
      expect((panel() as HTMLDialogElement).open).toBe(true);
      expect(
        document.activeElement?.getAttribute('aria-current'),
        'focus lands on current item',
      ).toBeTruthy();
      await user.keyboard('{Escape}');
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement, 'focus must return to the menu trigger').toBe(button);
    });

    it('renders no rail toggle: the drawer opens only from a trigger', () => {
      render(<MenuPage />);
      expect(screen.queryByRole('button', { name: 'Open section menu' })).toBeNull();
      expect(panel().classList.contains('is-open')).toBe(false);
    });
  });
});
