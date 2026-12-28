import { act, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fire } from '@/__tests__/helpers/render';
import { currentZone } from '@/lib/timezone/usable-places';
import { setupUser } from '@/tests/support/user';
import { input, ONLINE_INSTANT, renderAt, testId } from './ContactTimezone.setup';
import { gapMinutes, shortGap } from './ZonePreview';

const line = () => testId('ctz-youare').textContent;
const under = () => testId('ctz-detected').textContent;
const chip = () => testId('ctz-label-you').textContent;
const clocks = () => testId('ctz-clock-you').textContent;
const marked = () => screen.queryAllByText('preview').length;
const count = () => testId('ctz-count').textContent;
const options = () => screen.queryAllByRole('option');
const gaps = () => options().map((row) => row.textContent?.match(/[+-]?[\d:]+ h$/)?.[0]);
const useButton = () => screen.queryByRole('button', { name: /^use/ });
const pane = () => useButton()?.parentElement?.textContent;
const back = () => screen.queryByRole('button', { name: /back to the detected zone/i });

describe('time zone line', () => {
  it('writes the detected zone in IANA form', () => {
    renderAt(ONLINE_INSTANT);

    expect(line()).toBe('Your time zone: Europe/Berlin');
    expect(under()).toBe('auto-detected');
  });

  it.each([
    ['Asia/Calcutta', 'Asia/Kolkata', 'UTC+5:30'],
    ['Asia/Katmandu', 'Asia/Kathmandu', 'UTC+5:45'],
    ['America/Buenos_Aires', 'America/Argentina/Buenos_Aires', 'UTC-3'],
    ['Europe/Kiev', 'Europe/Kyiv', 'UTC+2'],
  ])('shows %s under its current name and names no city', (reported, current, offset) => {
    renderAt(ONLINE_INSTANT, reported);

    expect(line()).toBe(`Your time zone: ${current}`);
    expect(chip()).toContain(`you ·\u00a0${offset}`);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain(`you: ${offset},`);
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
    expect(line()).toBe('Your time zone: Europe/Berlin');
    await user.keyboard('{ArrowDown}');

    const city = chip()?.match(/^preview ·\u00a0(.+)\d\d:\d\d$/)?.[1] ?? 'no preview';
    expect(options()[1]?.textContent).toContain(city);
    expect(marked()).toBeGreaterThan(0);
    expect(clocks()).not.toBe(before);
    expect(line()).toMatch(/^Preview: \w+\/\w+/);
    expect(under()).toContain('not chosen yet');
    expect(testId('contact-timezone').hasAttribute('data-preview')).toBe(true);

    await user.keyboard('{Escape}');

    expect(clocks()).toBe(before);
    expect(marked()).toBe(0);
    expect(line()).toBe('Your time zone: Europe/Berlin');
    expect(under()).toBe('auto-detected');
    expect(testId('contact-timezone').hasAttribute('data-preview')).toBe(false);
  });

  it('previews the first match while typing and restores on leaving', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.type(input(), 'tokyo');

    expect(line()).toBe('Preview: Asia/Tokyo');
    expect(under()).toBe('Tokyo / Japan ·\u00a0not chosen yet');
    expect(testId('ctz-preview-live').textContent).toBe(
      'Preview: Tokyo / Japan, 00:00, 12 h ahead of São Paulo',
    );
    expect(document.activeElement).toBe(input());

    act(() => input().blur());

    expect(line()).toBe('Your time zone: Europe/Berlin');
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

  it('confirms with Enter and says who set it', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.type(input(), 'tokyo{Enter}');

    expect(line()).toBe('Your time zone: Asia/Tokyo');
    expect(under()).toBe('Tokyo / Japan ·\u00a0set by you');
  });

  it('confirms with the button in the preview', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await user.type(input(), 'tokyo');

    await user.click(useButton() as HTMLElement);

    expect(under()).toBe('Tokyo / Japan ·\u00a0set by you');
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

    expect(line()).toBe('Your time zone: Europe/Berlin');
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
      const lit = useButton()?.parentElement?.querySelectorAll('[data-on="true"]');
      expect(shared).toBeGreaterThan(0);
      expect(lit).toHaveLength(shared);
    },
  );

  it('shows city, country and the gap to São Paulo in each row', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.type(input(), 'tokyo');

    expect(options().map((row) => row.textContent)).toEqual(['Tokyo Japan+12 h']);
    expect(screen.getByText('Tokyo', { selector: 'mark' })).toBeTruthy();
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
