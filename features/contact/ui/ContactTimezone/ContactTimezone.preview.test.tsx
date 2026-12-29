import { act, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fire } from '@/__tests__/helpers/render';
import { currentZone } from '@/lib/timezone/usable-places';
import { setupUser } from '@/tests/support/user';
import {
  detected,
  input,
  ONLINE_INSTANT,
  preloadCities,
  renderAt,
  testId,
} from './ContactTimezone.setup';
import { gapMinutes, shortGap } from './ZonePreview';

const line = () => testId('ctz-youare').textContent;
const under = () => testId('ctz-detected').textContent;
const chip = () => testId('ctz-label-you').textContent;
const clocks = () => testId('ctz-clock-you').textContent;
const type = (user: ReturnType<typeof setupUser>, text: string) => user.type(input(), text);
const count = () => testId('ctz-count').textContent;
const options = () => screen.queryAllByRole('option');
const gaps = () => options().map((row) => row.textContent?.match(/[+-]?[\d:]+ h$/)?.[0]);
const useButton = () => screen.queryByRole('button', { name: /^use/ });
const pane = () => useButton()?.parentElement?.textContent;
const marked = (text: string) => screen.getByText(text, { selector: 'mark' });
const previewing = () => testId('contact-timezone').hasAttribute('data-preview');
const back = () => screen.queryByRole('button', { name: /back to the detected zone/i });

describe('time zone line', () => {
  it('writes the detected zone in IANA form', () => {
    renderAt(ONLINE_INSTANT);

    expect(line()).toBe('Time zone: Europe/Berlin');
    expect(under()).toBe('auto-detected');
  });

  it.each([
    ['Asia/Calcutta', 'Asia/Kolkata', 'UTC+5:30'],
    ['Asia/Katmandu', 'Asia/Kathmandu', 'UTC+5:45'],
    ['America/Buenos_Aires', 'America/\u2026/Buenos_Aires', 'UTC-3'],
    ['Europe/Kiev', 'Europe/Kyiv', 'UTC+2'],
  ])('shows %s under its current name and names no city', (reported, current, offset) => {
    renderAt(ONLINE_INSTANT, reported);

    expect(line()).toBe(`Time zone: ${current}`);
    expect(chip()).toContain(`you ·\u00a0${offset}`);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain(`you: ${offset},`);
  });

  it('writes the current name when the browser refuses it and knows only the former one', async () => {
    detected.refused = 'Europe/Kyiv';
    await preloadCities();
    renderAt(ONLINE_INSTANT, 'Europe/Kiev');

    expect(line()).toBe('Time zone: Europe/Kyiv');
  });

  it('gives the current name to a zone an older browser only knows by its former one', () => {
    expect(currentZone('Europe/Kiev')).toBe('Europe/Kyiv');
    expect(currentZone('America/Godthab')).toBe('America/Nuuk');
    expect(currentZone('America/Denver')).toBe('America/Denver');
  });
});

describe('time zone preview', () => {
  it('previews the city the arrows reach and restores everything on Escape', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const before = clocks();

    await user.click(input());
    expect(line()).toBe('Time zone: Europe/Berlin');
    await user.keyboard('{ArrowDown}');

    const city = chip()?.match(/^you ·\u00a0(.+)\d\d:\d\d$/)?.[1] ?? 'no preview';
    expect(options()[0]?.textContent).toContain(city);
    expect(clocks()).not.toBe(before);
    expect(line()).toMatch(/^Preview: \w+\/\w+/);
    expect(under()).toMatch(new RegExp(`^${city} / `));
    expect(previewing()).toBe(true);

    await user.keyboard('{Escape}');

    expect(clocks()).toBe(before);
    expect(line()).toBe('Time zone: Europe/Berlin');
    expect(under()).toBe('auto-detected');
    expect(previewing()).toBe(false);
  });

  it('previews the first match while typing and restores on leaving', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.type(input(), 'tokyo');

    expect(line()).toBe('Preview: Asia/Tokyo');
    expect(under()).toBe('Tokyo / Japan');
    expect(document.activeElement).toBe(input());

    act(() => input().blur());

    expect(line()).toBe('Time zone: Europe/Berlin');
  });

  it('shows hour, day, gap, country and shared hours of the previewed city', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.type(input(), 'tokyo');

    expect(pane()).toContain('00:00');
    expect(pane()).toContain('tomorrow');
    expect(pane()).toContain('12 h ahead of São Paulo');
    expect(pane()).toContain('Japan');
    expect(pane()).toContain('0 h in common');
    expect(pane()).toContain('09h18h');
  });

  it('confirms with Enter', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.type(input(), 'tokyo{Enter}');

    expect(line()).toBe('Time zone: Asia/Tokyo');
    expect(under()).toBe('Tokyo / Japan');
  });

  it('confirms with the button in the preview', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await user.type(input(), 'tokyo');

    await user.click(useButton() as HTMLElement);

    expect(under()).toBe('Tokyo / Japan');
    expect(input().getAttribute('aria-expanded')).toBe('false');
  });

  it('previews the row under the pointer', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await user.click(input());
    const third = options()[2] as HTMLElement;

    fire(third, new MouseEvent('mousemove', { bubbles: true }));

    expect(third.getAttribute('aria-selected')).toBe('true');
    expect(line()).toMatch(/^Preview: /);
  });

  it('goes back to the detected zone after a choice', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    expect(back()).toBeNull();
    await user.type(input(), 'tokyo{Enter}');

    const control = back() as HTMLElement;
    expect(control.textContent).toContain('UTC+1');
    await user.click(control);

    expect(line()).toBe('Time zone: Europe/Berlin');
    expect(under()).toBe('auto-detected');
    expect(back()).toBeNull();
    expect(document.activeElement).toBe(input());
  });
});

describe('time zone list', () => {
  it.each(['Europe/Berlin', 'America/New_York', 'Asia/Calcutta', 'America/Sao_Paulo'])(
    'suggests six cities with different hours, none at the hour of %s',
    async (zone) => {
      const user = setupUser();
      renderAt(ONLINE_INSTANT, zone);

      await user.click(input());

      expect(options()).toHaveLength(6);
      expect(new Set(gaps()).size).toBe(6);
      expect(gaps()).not.toContain(shortGap(gapMinutes(zone, ONLINE_INSTANT)));
    },
  );

  it.each(['new york', 'lisbon', 'dubai'])(
    'lights every shared hour of %s in the bar',
    async (city) => {
      const user = setupUser();
      renderAt(ONLINE_INSTANT);

      await user.type(input(), city);

      const shared = Number(pane()?.match(/(\d+) h in common/)?.[1]);
      const lit = useButton()?.parentElement?.innerHTML.match(/data-on="true"/g);
      expect(shared).toBeGreaterThan(0);
      expect(lit).toHaveLength(shared);
    },
  );

  it('shows city, country and the gap to São Paulo in each row', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.type(input(), 'tokyo');

    expect(options().map((row) => row.textContent)).toEqual(['Tokyo Japan+12 h']);
    expect(marked('Tokyo')).toBeTruthy();
  });

  it('marks the start of a name typed without its accent', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await type(user, 'sao pa');

    expect(marked('São Pa')).toBeTruthy();
  });

  it('closes on Enter without choosing when nothing was typed or moved', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.click(input());
    await user.keyboard('{Enter}');

    expect(input().getAttribute('aria-expanded')).toBe('false');
    expect(line()).toBe('Time zone: Europe/Berlin');
    expect(back()).toBeNull();
  });

  it('announces the preview once the visitor pauses, and not again as minutes pass', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const spoken = () => testId('ctz-preview-live').textContent;
    const expected = 'Preview: Tokyo / Japan, 12 h ahead of São Paulo';

    await type(user, 'tokyo');
    expect(spoken()).toBe('');
    act(() => vi.advanceTimersByTime(1400));
    expect(spoken()).toBe(expected);
    act(() => vi.advanceTimersByTime(120_000));
    expect(spoken()).toBe(expected);
  });

  it('empties the field when the visitor leaves it', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await type(user, 'tokyo');

    act(() => input().blur());

    expect(input()).toHaveValue('');
  });

  it('keeps the search while another window has the focus', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await type(user, 'tokyo');

    fire(input(), new FocusEvent('focusout', { bubbles: true }));

    expect(document.activeElement).toBe(input());
    expect(input()).toHaveProperty('value', 'tokyo');
    expect(input().getAttribute('aria-expanded')).toBe('true');
    expect(line()).toBe('Preview: Asia/Tokyo');
  });

  it.each(['dragend', 'contextmenu', 'pointercancel'])(
    'leaves the search when a press outside ends in %s',
    async (ending) => {
      const user = setupUser();
      renderAt(ONLINE_INSTANT);
      await type(user, 'tokyo');

      fire(document.body, new MouseEvent('mousedown', { bubbles: true }));
      act(() => input().blur());
      expect(input().getAttribute('aria-expanded')).toBe('true');
      fire(document.body, new MouseEvent(ending, { bubbles: true }));
      act(() => vi.advanceTimersByTime(10));

      expect(input().getAttribute('aria-expanded')).toBe('false');
      expect(input()).toHaveProperty('value', '');
      expect(line()).toBe('Time zone: Europe/Berlin');
    },
  );

  it('keeps the search when a press gives the focus back to the field', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await type(user, 'tokyo');

    fire(document.body, new MouseEvent('mousedown', { bubbles: true }));
    act(() => input().blur());
    act(() => input().focus());
    fire(document.body, new MouseEvent('mouseup', { bubbles: true }));
    act(() => vi.advanceTimersByTime(10));

    expect(input()).toHaveProperty('value', 'tokyo');
    expect(input().getAttribute('aria-expanded')).toBe('true');
  });

  it('proposing during a preview confirms the previewed city', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await type(user, 'new york');

    const button = screen.getByRole('button', { name: 'PROPOSE_IN_MESSAGE ↙' });
    const press = (event: string) => fire(button, new MouseEvent(event, { bubbles: true }));
    press('mousedown');
    act(() => input().blur());
    press('mouseup');
    expect(input().getAttribute('aria-expanded')).toBe('true');
    press('click');
    act(() => vi.advanceTimersByTime(10));

    expect(input().getAttribute('aria-expanded')).toBe('false');

    expect(line()).toBe('Time zone: America/New_York');
    expect(testId('ctz-proposed')).toBeTruthy();
  });

  it('counts only what the list can reach', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.type(input(), 'a');

    expect(options()).toHaveLength(30);
    expect(count()).toBe('1 of 30');
    await user.keyboard('{ArrowDown}');
    expect(count()).toBe('2 of 30');
    await user.clear(input());
    await user.type(input(), 'zzzz');
    expect(count()).toBe('0');
    expect(pane()).toBeUndefined();
  });
});
