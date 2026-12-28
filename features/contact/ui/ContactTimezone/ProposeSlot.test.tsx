import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';
import { messageStore } from '../ContactForm/messageStore';
import { preloadCities } from './ContactTimezone.cities.fake';
import { ContactTimezone } from './ContactTimezone.client';
import { ProposeSlot } from './ProposeSlot.client';

beforeEach(preloadCities);

const detected = vi.hoisted(() => ({ zone: 'Europe/Berlin' }));
const mapRenders = vi.hoisted(() => ({ count: 0 }));

vi.mock('@/lib/timezone/zones', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/timezone/zones')>()),
  detectTimeZone: () => detected.zone,
}));

vi.mock('./ContactTimezoneMap', () => ({
  ContactTimezoneMap: () => {
    mapRenders.count += 1;
    return null;
  },
}));

const { timezone: copy } = contactCopy[SITE_LOCALE.en];
const ONLINE_INSTANT = new Date('2026-01-15T15:00:00Z');
const SLOT = { you: '14:00', erik: '10:00' };
const LINE = 'Would a call at 14:00 work for you?';

const proposeButton = () => screen.getByRole('button', { name: copy.propose.label });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });
  vi.setSystemTime(ONLINE_INSTANT);
  messageStore.reset();
  mapRenders.count = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  act(() => messageStore.reset());
});

describe('ProposeSlot', () => {
  it('keeps each time with its name and shows no confirmation before a proposal', () => {
    render(<ProposeSlot copy={copy} slot={SLOT} slotLine={LINE} />);

    const { you, separator, erik } = copy.slot;
    const times = `${SLOT.you}\u00a0${you}${separator}${SLOT.erik}\u00a0${erik}`;
    expect(screen.getAllByRole('paragraph').map((line) => line.textContent)).toContain(times);
    expect(screen.queryByText(copy.propose.added)).toBeNull();
  });

  it('appends the line to the message and confirms it', async () => {
    const user = setupUser();
    render(<ProposeSlot copy={copy} slot={SLOT} slotLine={LINE} />);

    await user.click(proposeButton());

    expect(messageStore.getSnapshot()).toBe(LINE);
    expect(screen.getByText(copy.propose.added).textContent).toBe(copy.propose.added);
  });

  it('drops the confirmation when the visitor deletes the proposed line', async () => {
    const user = setupUser();
    render(<ProposeSlot copy={copy} slot={SLOT} slotLine={LINE} />);
    await user.click(proposeButton());

    act(() => messageStore.set(''));

    expect(screen.queryByText(copy.propose.added)).toBeNull();
  });

  it('drops the confirmation when the slot line changes', async () => {
    const user = setupUser();
    const { rerender } = render(<ProposeSlot copy={copy} slot={SLOT} slotLine={LINE} />);
    await user.click(proposeButton());

    rerender(<ProposeSlot copy={copy} slot={SLOT} slotLine={`${LINE} Later.`} />);

    expect(screen.queryByText(copy.propose.added)).toBeNull();
  });

  it('focuses the message field from the confirmation link', async () => {
    const user = setupUser();
    const field = document.createElement('textarea');
    field.id = 'msg-field';
    document.body.append(field);
    render(<ProposeSlot copy={copy} slot={SLOT} slotLine={LINE} />);
    let unbind: (() => void) | null = null;
    act(() => {
      unbind = messageStore.bindField('msg-field');
    });
    await user.click(proposeButton());

    await user.click(screen.getByRole('link', { name: copy.propose.focusLink }));

    expect(document.activeElement).toBe(field);
    act(() => unbind?.());
    field.remove();
  });

  it('offers no button and says so when there is no slot', () => {
    render(<ProposeSlot copy={copy} slot={null} slotLine={null} />);

    expect(screen.queryByRole('button', { name: copy.propose.label })).toBeNull();
    expect(screen.getByText(copy.slot.none).textContent).toContain(copy.slot.none);
  });

  it('keeps focus on the propose button after a keyboard activation', async () => {
    const user = setupUser();
    render(<ProposeSlot copy={copy} slot={SLOT} slotLine={LINE} />);
    const button = proposeButton();
    button.focus();

    await user.keyboard('{Enter}');

    expect(document.activeElement).toBe(button);
    expect(screen.getByText(copy.propose.added)).not.toBeNull();
  });
});

describe('ContactTimezone slot state isolation', () => {
  it('does not re-render the panel when a slot is proposed or the message changes', async () => {
    const user = setupUser();
    detected.zone = 'Europe/Berlin';
    render(<ContactTimezone copy={copy} />);
    const before = mapRenders.count;

    await user.click(proposeButton());
    expect(screen.getByText(copy.propose.added)).not.toBeNull();
    act(() => messageStore.set(''));

    expect(screen.queryByText(copy.propose.added)).toBeNull();
    expect(mapRenders.count).toBe(before);
  });
});
