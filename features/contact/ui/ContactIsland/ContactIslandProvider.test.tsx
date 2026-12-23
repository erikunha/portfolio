import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { ContactForm } from '../ContactForm/ContactForm.client';
import { fillValidForm } from '../ContactForm/ContactForm.setup';
import { messageStore } from '../ContactForm/messageStore';
import { ProposeSlot } from '../ContactTimezone/ProposeSlot.client';
import { ContactIslandProvider } from './ContactIslandProvider.client';

const copy = contactCopy[SITE_LOCALE.en];
const SLOT = { you: '14:00', erik: '10:00' };
const LINE = 'Would a call at 14:00 work for you?';
const MESSAGE_LABEL = '$ message:';

function Pair({ label }: { label: string }) {
  return (
    <section aria-label={label}>
      <ContactIslandProvider>
        <ContactForm copy={copy} chrome={contactChrome[SITE_LOCALE.en]} />
        <ProposeSlot copy={copy.timezone} slot={SLOT} slotLine={LINE} />
      </ContactIslandProvider>
    </section>
  );
}

const pair = (label: string) => within(screen.getByRole('region', { name: label }));
const messageOf = (label: string) =>
  pair(label).getByLabelText(MESSAGE_LABEL) as HTMLTextAreaElement;

afterEach(() => {
  act(() => messageStore.reset());
  vi.unstubAllGlobals();
});

describe('ContactIslandProvider', () => {
  it('keeps the message of two form and slot pairs apart', async () => {
    render(
      <>
        <Pair label="first" />
        <Pair label="second" />
      </>,
    );

    await setupUser().click(
      pair('first').getByRole('button', { name: copy.timezone.propose.label }),
    );

    expect(messageOf('first').value).toBe(LINE);
    expect(pair('first').getByText(copy.timezone.propose.added)).not.toBeNull();
    expect(messageOf('second').value).toBe('');
    expect(pair('second').queryByText(copy.timezone.propose.added)).toBeNull();
    expect(messageStore.getSnapshot()).toBe('');
  });

  it('starts a remounted pair empty because unmounting drops its store', async () => {
    const first = render(<Pair label="pair" />);
    await setupUser().type(messageOf('pair'), 'typed before leaving');
    expect(messageOf('pair')).toHaveValue('typed before leaving');
    first.unmount();

    render(<Pair label="pair" />);

    expect(messageOf('pair').value).toBe('');
  });

  it('clears the pair message after a delivered send', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ok: true })),
    );
    const { container } = render(<Pair label="pair" />);
    const user = await fillValidForm(container);
    await user.click(pair('pair').getByRole('button', { name: copy.form.submit }));
    await flushMicrotasks();
    await user.click(pair('pair').getByRole('button', { name: copy.dismiss.aria }));

    expect(messageOf('pair').value, 'the sent text must not outlive the send').toBe('');
  });
});
