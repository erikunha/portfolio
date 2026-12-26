import { act, render, screen, waitFor } from '@testing-library/react';
import { Activity } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contactFormProps } from '@/__tests__/helpers/contact-form';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';
import { ContactIslandProvider } from '../ContactIsland/ContactIslandProvider.client';
import { ProposeSlot } from '../ContactTimezone/ProposeSlot.client';
import { ContactForm } from './ContactForm.client';

const copy = contactCopy[SITE_LOCALE.en];
const SLOT = { you: '14:00', erik: '10:00' };
const LINE = 'Would a call at 14:00 work for you?';
const TYPED_MESSAGE = 'A platform engineering role.';
const DELIVERED = { status: 200, body: { ok: true, requestId: 'a-request' } };

function page(mode: 'visible' | 'hidden') {
  return (
    <Activity mode={mode}>
      <ContactIslandProvider>
        <ProposeSlot copy={copy.timezone} slot={SLOT} slotLine={LINE} />
        <ContactForm {...contactFormProps(SITE_LOCALE.en)} />
      </ContactIslandProvider>
    </Activity>
  );
}

const field = (label: string) => screen.getByRole<HTMLInputElement>('textbox', { name: label });
const messageField = () => field(copy.form.messageLabel);
const proposeButton = () => screen.getByRole('button', { name: copy.timezone.propose.label });

async function sendLeaveAndReturn() {
  const releases: ((response: Response) => void)[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>((resolve) => releases.push(resolve))),
  );
  const user = setupUser();
  const view = render(page('visible'));
  await user.type(field(copy.form.nameLabel), 'Ada');
  await user.type(field(copy.form.emailLabel), 'ada@example.com');
  await user.type(messageField(), TYPED_MESSAGE);
  await user.click(screen.getByRole('button', { name: copy.form.submit }));
  await act(async () => view.rerender(page('hidden')));
  await act(async () => view.rerender(page('visible')));
  const delivered = Response.json(DELIVERED.body, { status: DELIVERED.status });
  return { user, deliver: () => act(async () => releases.shift()?.(delivered)) };
}

describe('a send that is still running when the visitor comes back to the page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('still holds back a proposed time, so delivery deletes nothing written after the send', async () => {
    const { user, deliver } = await sendLeaveAndReturn();

    await user.click(proposeButton());

    expect(proposeButton()).toHaveAttribute('aria-disabled', 'true');
    expect(messageField()).toHaveValue(TYPED_MESSAGE);
    expect(screen.queryByText(copy.timezone.propose.added)).toBeNull();

    await deliver();
    await waitFor(() => expect(proposeButton()).not.toHaveAttribute('aria-disabled', 'true'));
    await user.click(proposeButton());
    await user.click(screen.getByRole('button', { name: copy.dismiss.aria }));

    expect(messageField()).toHaveValue(LINE);
  });
});
