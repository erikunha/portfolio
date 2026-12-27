import { act, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { setupUser } from '@/tests/support/user';
import { messageStore } from '../ContactForm/messageStore';
import { copy, ONLINE_INSTANT, renderAt } from './ContactTimezone.setup';

describe('ContactTimezone best slot and propose', () => {
  it('joins the two slot times with the separator from content', () => {
    renderAt(ONLINE_INSTANT);

    const times = screen
      .getAllByRole('paragraph')
      .find((paragraph) =>
        paragraph.textContent?.includes(`${copy.slot.you}${copy.slot.separator}`),
      );
    expect(times?.textContent).toContain(`${copy.slot.you}${copy.slot.separator}`);
  });

  const expectedLine =
    'Would a call at 14:00 my time (Berlin), on a working day, work for you? That is 10:00 for you in São Paulo.';

  it('asks for one time when the visitor shares the clock with Erik', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT, 'America/Sao_Paulo');
    messageStore.set('');

    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    expect(messageStore.getSnapshot()).toBe(
      'Would a call at 10:00, on a working day, work for you? We are on the same clock.',
    );
  });

  it('shows the earliest shared half hour in both zones', () => {
    renderAt(ONLINE_INSTANT);

    const times = screen
      .getAllByRole('paragraph')
      .find((paragraph) =>
        paragraph.textContent?.includes(`${copy.slot.you}${copy.slot.separator}`),
      );
    expect(times?.textContent).toBe(
      `14:00\u00a0${copy.slot.you}${copy.slot.separator}10:00\u00a0${copy.slot.erik}`,
    );
  });

  it('appends the slot line to the contact message through the shared store', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    messageStore.set('Hi Erik');

    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    expect(messageStore.getSnapshot()).toBe(`Hi Erik\n${expectedLine}`);
    expect(screen.getByText(copy.propose.added).textContent).toBe(copy.propose.added);
  });

  it('does not add the same line twice', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    const button = screen.getByRole('button', { name: copy.propose.label });

    await user.click(button);
    await user.click(button);

    expect(messageStore.getSnapshot()).toBe(expectedLine);
  });

  it('forgets the confirmation once the slot changes', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await user.click(screen.getByRole('button', { name: copy.propose.label }));
    expect(screen.queryByText(copy.propose.added)).not.toBeNull();

    const field = screen.getByRole('combobox', { name: copy.search.label });
    await user.type(field, 'new york');
    await user.keyboard('{Enter}');

    expect(screen.queryByText(copy.propose.added)).toBeNull();
  });

  it('offers no propose button when there is no live window', () => {
    renderAt(ONLINE_INSTANT, 'Asia/Tokyo');

    expect(screen.getByText(copy.slot.none)).toBeVisible();
    expect(screen.queryByRole('button', { name: copy.propose.label })).toBeNull();
  });
});

describe('ContactTimezone link back to the message field', () => {
  const FIELD_ID = 'contact-message-field';

  function renderWithField() {
    const unbind = messageStore.bindField(FIELD_ID);
    const view = renderAt(ONLINE_INSTANT);
    const field = document.createElement('textarea');
    field.id = FIELD_ID;
    document.body.append(field);
    return {
      field,
      cleanup: () => {
        act(() => unbind());
        field.remove();
        view.unmount();
      },
    };
  }

  const focusLink = () => screen.queryByRole('link', { name: copy.propose.focusLink });

  it('shows no link until a slot was added to the message', () => {
    const { cleanup } = renderWithField();

    expect(focusLink()).toBeNull();

    cleanup();
  });

  it('offers a link to the message field once the slot was added', async () => {
    const user = setupUser();
    const { cleanup } = renderWithField();

    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    expect(screen.getByText(copy.propose.added).textContent).toBe(copy.propose.added);
    expect(focusLink()?.getAttribute('href')).toBe(`#${FIELD_ID}`);

    cleanup();
  });

  it('moves keyboard focus to the message field when the link is used', async () => {
    const user = setupUser();
    const { field, cleanup } = renderWithField();
    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    const link = screen.getByRole('link', { name: copy.propose.focusLink });
    const observedClick = vi.fn<(event: MouseEvent) => void>();
    document.addEventListener('click', observedClick, { once: true });
    await user.click(link);
    document.removeEventListener('click', observedClick);

    expect(observedClick).toHaveBeenCalledOnce();
    expect(
      observedClick.mock.calls[0]?.[0].defaultPrevented,
      'the click is handled, so the page does not jump to a hash',
    ).toBe(true);
    expect(document.activeElement).toBe(field);

    cleanup();
  });

  it('drops the confirmation and the link when the form clears the message after a send', async () => {
    const user = setupUser();
    const { cleanup } = renderWithField();
    await user.click(screen.getByRole('button', { name: copy.propose.label }));
    expect(screen.queryByText(copy.propose.added)).not.toBeNull();

    act(() => {
      messageStore.reset();
    });

    expect(screen.queryByText(copy.propose.added), 'no stale confirmation').toBeNull();
    expect(focusLink(), 'no link to a field that is gone').toBeNull();

    cleanup();
  });

  it('drops the confirmation when the visitor deletes the proposed line', async () => {
    const user = setupUser();
    const { cleanup } = renderWithField();
    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    act(() => {
      messageStore.set('hello');
    });

    expect(screen.queryByText(copy.propose.added)).toBeNull();

    cleanup();
  });

  it('keeps the confirmation while the visitor types around the proposed line', async () => {
    const user = setupUser();
    const { cleanup } = renderWithField();
    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    act(() => {
      messageStore.set(`Hi Erik\n${messageStore.getSnapshot()}\nThanks`);
    });

    expect(screen.queryByText(copy.propose.added)).not.toBeNull();

    cleanup();
  });

  it('confirms again when the same slot is proposed after the message was cleared', async () => {
    const user = setupUser();
    const { cleanup } = renderWithField();
    await user.click(screen.getByRole('button', { name: copy.propose.label }));
    act(() => {
      messageStore.reset();
    });

    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    expect(screen.queryByText(copy.propose.added)).not.toBeNull();

    cleanup();
  });

  it('keeps the link out of the live region so the announcement stays the confirmation', async () => {
    const user = setupUser();
    const { cleanup } = renderWithField();
    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    const confirmation = screen.getByText(copy.propose.added);
    const region = screen.getAllByRole('status').find((status) => status.contains(confirmation));

    expect(region?.textContent).toBe(copy.propose.added);
    expect(region?.contains(focusLink())).toBe(false);

    cleanup();
  });

  it('offers no link when no form field is mounted to receive focus', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);

    await user.click(screen.getByRole('button', { name: copy.propose.label }));

    expect(screen.getByText(copy.propose.added).textContent).toBe(copy.propose.added);
    expect(focusLink()).toBeNull();
  });

  it('offers the link as soon as the form field mounts after the slot was added', async () => {
    const user = setupUser();
    renderAt(ONLINE_INSTANT);
    await user.click(screen.getByRole('button', { name: copy.propose.label }));
    expect(focusLink()).toBeNull();

    let unbind: () => void = vi.fn();
    act(() => {
      unbind = messageStore.bindField(FIELD_ID);
    });

    expect(
      focusLink()?.getAttribute('href'),
      'the panel and the form hydrate as separate islands, so the field can mount after the click',
    ).toBe(`#${FIELD_ID}`);

    act(() => {
      unbind();
    });

    expect(focusLink(), 'no link to a field that unmounted').toBeNull();
  });
});
