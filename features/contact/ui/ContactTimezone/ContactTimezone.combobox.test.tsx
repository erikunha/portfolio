import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fire } from '@/__tests__/helpers/render';
import { setupUser } from '@/tests/support/user';
import {
  ContactTimezone,
  copy,
  detected,
  input,
  ONLINE_INSTANT,
  renderAt,
  testId,
} from './ContactTimezone.setup';

describe('ContactTimezone combobox', () => {
  it('wires the WAI-ARIA combobox attributes and starts closed', () => {
    renderAt(ONLINE_INSTANT);

    const field = input();
    const listbox = screen.getByRole('listbox', { hidden: true });
    expect(field.getAttribute('aria-expanded')).toBe('false');
    expect(field.getAttribute('aria-controls')).toBe(listbox.id);
    expect(field.getAttribute('aria-autocomplete')).toBe('list');
    expect(listbox.hasAttribute('hidden')).toBe(true);
  });

  it('opens on ArrowDown and moves the active option without leaving the input', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const field = input();
    await user.tab();
    expect(document.activeElement).toBe(field);

    await user.keyboard('{ArrowDown}');

    expect(field.getAttribute('aria-expanded')).toBe('true');
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThan(1);
    expect(field.getAttribute('aria-activedescendant')).toBeNull();
    expect(options[0]?.getAttribute('aria-selected')).toBe('false');

    await user.keyboard('{ArrowDown}');
    expect(field.getAttribute('aria-activedescendant')).toBe(options[0]?.id);
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');

    await user.keyboard('{ArrowDown}');
    expect(field.getAttribute('aria-activedescendant')).toBe(options[1]?.id);
    expect(options[0]?.getAttribute('aria-selected')).toBe('false');

    await user.keyboard('{ArrowUp}');
    expect(field.getAttribute('aria-activedescendant')).toBe(options[0]?.id);
    expect(document.activeElement).toBe(field);
  });

  it('filters by what is typed and shows city, country and local time', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const field = input();

    await user.type(field, 'tokyo');

    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]?.textContent).toContain('Tokyo Japan');
    expect(options[0]?.textContent).toContain('+12 h');
  });

  it('picks the active option with Enter, closes, and keeps focus in the input', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const field = input();
    await user.tab();
    expect(document.activeElement).toBe(field);

    await user.type(field, 'tokyo');
    await user.keyboard('{Enter}');

    expect(testId('ctz-youare').textContent).toBe('Time zone: Asia/Tokyo');
    expect(testId('ctz-detected').textContent).toBe('Tokyo / Japan');
    expect(field.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(field);
    expect(field).toHaveValue('');
    expect(screen.getByText('Tokyo').parentElement?.textContent).toBe('you ·\u00a0Tokyo');
  });

  it('closes on Escape without changing the zone', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const field = input();
    await user.tab();
    expect(document.activeElement).toBe(field);
    await user.keyboard('{ArrowDown}');

    await user.keyboard('{Escape}');

    expect(field.getAttribute('aria-expanded')).toBe('false');
    expect(testId('ctz-place').textContent).toBe('Europe/Berlin');
    expect(document.activeElement).toBe(field);
  });

  it('clears the typed text and closes the list on Escape', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const field = input();
    await user.type(field, 'tokyo');
    await user.keyboard('{Escape}');

    expect(field).toHaveValue('');
    expect(field.getAttribute('aria-expanded')).toBe('false');
  });

  it('picks an option on click without taking focus from the input', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const field = input();
    await user.tab();
    expect(document.activeElement).toBe(field);
    await user.type(field, 'new york');
    const option = screen.getByRole('option', { name: /New York United States/ });

    const mouseDown = vi.fn<(event: MouseEvent) => void>();
    option.addEventListener('mousedown', mouseDown, { once: true });
    await user.click(option);

    expect(mouseDown).toHaveBeenCalledTimes(1);
    expect(mouseDown.mock.calls[0]?.[0].defaultPrevented).toBe(true);

    expect(testId('ctz-place').textContent).toBe('America/New_York');
    expect(document.activeElement).toBe(field);
  });

  it('gives the size of the whole list once before anything is typed', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.click(input());

    expect(testId('ctz-count').textContent).toMatch(/^1,\d{3}$/);
  });

  it('says how many cities match', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.type(input(), 'tokyo');

    expect(testId('ctz-count').textContent).toBe('1 of 1');
  });

  it('announces the count only once the typing has stopped', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const live = testId('ctz-count-live');
    expect(live.getAttribute('role')).toBe('status');
    expect(live.closest('[hidden]')).toBeNull();
    expect(live.textContent).toBe('');

    await user.type(input(), 'tokyo');
    expect(live.textContent).toBe('');
    act(() => {
      vi.advanceTimersByTime(1400);
    });
    expect(live.textContent).toBe('Cities in the list: 1');

    await user.clear(input());
    await user.type(input(), 'zzzzzz');
    act(() => {
      vi.advanceTimersByTime(1400);
    });
    expect(live.textContent).toBe(copy.search.empty);
  });

  it('marks a city picked in the detected zone as the choice of the reader', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await user.type(input(), 'munich');
    await user.keyboard('{Enter}');

    expect(testId('ctz-detected').textContent).toBe('Munich / Germany');
    expect(testId('contact-timezone').hasAttribute('data-picked')).toBe(true);
  });

  it('ignores Enter while the keyboard is still composing a letter', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await user.type(input(), 'tokyo');

    fire(input(), new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));

    expect(testId('ctz-youare').textContent).toBe('Preview: Asia/Tokyo');
    expect(testId('contact-timezone').hasAttribute('data-picked')).toBe(false);
  });

  it('clears the count announcement when the list closes', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const field = input();
    await user.type(field, 'tokyo');
    await user.keyboard('{Escape}');

    expect(testId('ctz-count-live').textContent).toBe('');
  });

  it('shows an empty result without a selected option', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const field = input();

    await user.type(field, 'zzzzzz');

    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(field.hasAttribute('aria-activedescendant')).toBe(false);
  });

  it('gives two panels distinct ids', () => {
    detected.zone = 'Europe/Berlin';
    vi.setSystemTime(ONLINE_INSTANT);
    const { container } = render(
      <>
        <ContactTimezone copy={copy} />
        <ContactTimezone copy={copy} />
      </>,
    );

    const ids = [...container.querySelectorAll('[id]')].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
