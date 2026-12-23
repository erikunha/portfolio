import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { ContactIslandProvider } from '../ContactIsland/ContactIslandProvider.client';
import { ProposeSlot } from '../ContactTimezone/ProposeSlot.client';
import { ContactForm } from './ContactForm.client';
import { messageStore } from './messageStore';

const copy = contactCopy[SITE_LOCALE.en];
const SLOT = { you: '14:00', erik: '10:00' };
const LINE = 'Would a call at 14:00 work for you?';
const TYPED = { name: 'Ada', email: 'ada@example.com', message: 'A platform engineering role.' };
const SENT_FIELDS = { ...TYPED, field_company: '' };
const STORAGE_FAILURE = {
  status: 502,
  body: { ok: false, requestId: 'a-request', error: { code: 'storage_unavailable', message: 'x' } },
};

interface Posted {
  name: string;
  email: string;
  message: string;
  field_company: string;
}

function barrier() {
  const posts: Posted[] = [];
  const releases: Array<(response: Response) => void> = [];
  const fetchMock = vi.fn((_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)) as Posted);
    return new Promise<Response>((resolve) => releases.push(resolve));
  });
  vi.stubGlobal('fetch', fetchMock);
  const release = async (status: number, body: unknown) => {
    await act(async () => {
      releases.shift()?.(Response.json(body, { status }));
    });
  };
  return { posts, release, calls: () => fetchMock.mock.calls.length };
}

function mountPair() {
  return render(
    <ContactIslandProvider>
      <ProposeSlot copy={copy.timezone} slot={SLOT} slotLine={LINE} />
      <ContactForm copy={copy} chrome={contactChrome[SITE_LOCALE.en]} />
    </ContactIslandProvider>,
  );
}

const proposeButton = () => screen.getByRole('button', { name: copy.timezone.propose.label });
const sendButton = () => screen.getByRole('button', { name: copy.form.submit });
const field = (name: string) => screen.getByRole('textbox', { name });
const messageField = () => field(copy.form.messageLabel);
const occurrences = (text: string, part: string) => text.split(part).length - 1;

async function fillAndSend(user: ReturnType<typeof setupUser>) {
  await user.type(field(copy.form.nameLabel), TYPED.name);
  await user.type(field(copy.form.emailLabel), TYPED.email);
  await user.type(messageField(), TYPED.message);
  sendButton().focus();
  await user.keyboard('{Enter}');
}

describe('a time proposed while the message is being sent', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [
      'keyboard',
      async (user: ReturnType<typeof setupUser>) => {
        proposeButton().focus();
        await user.keyboard('{Enter}');
      },
    ],
    ['pointer', async (user: ReturnType<typeof setupUser>) => user.click(proposeButton())],
  ])(
    'is held back and not confirmed, then goes into the retry once (%s)',
    async (_input, activate) => {
      const user = setupUser();
      const wire = barrier();
      mountPair();
      await fillAndSend(user);
      await waitFor(() => expect(wire.calls()).toBe(1));

      await activate(user);

      expect(wire.posts).toEqual([SENT_FIELDS]);
      expect(screen.queryByText(copy.timezone.propose.added)).toBeNull();
      expect(proposeButton().getAttribute('aria-disabled')).toBe('true');
      expect(messageField()).toHaveValue(TYPED.message);

      await wire.release(STORAGE_FAILURE.status, STORAGE_FAILURE.body);
      await waitFor(() => expect(sendButton()).toBeTruthy());
      expect(messageField()).toHaveValue(TYPED.message);
      expect(proposeButton().getAttribute('aria-disabled')).not.toBe('true');

      await activate(user);
      expect(screen.getByText(copy.timezone.propose.added)).toBeVisible();
      expect(messageField()).toHaveValue(`${TYPED.message}\n${LINE}`);
      sendButton().focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(wire.calls()).toBe(2));

      expect(wire.posts[1]).toEqual({ ...SENT_FIELDS, message: `${TYPED.message}\n${LINE}` });
      expect(occurrences(wire.posts[1]?.message ?? '', LINE)).toBe(1);
    },
  );

  it('keeps focus on the propose button while the proposal is held back', async () => {
    const user = setupUser();
    const wire = barrier();
    mountPair();
    await fillAndSend(user);
    await waitFor(() => expect(wire.calls()).toBe(1));

    proposeButton().focus();
    await user.keyboard('{Enter}');

    expect(document.activeElement).toBe(proposeButton());
  });
});

describe('a time proposed before the message is sent', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is confirmed and goes into the body once, again once after a failed send', async () => {
    const user = setupUser();
    const wire = barrier();
    mountPair();
    await user.type(field(copy.form.nameLabel), TYPED.name);
    await user.type(field(copy.form.emailLabel), TYPED.email);
    await user.type(messageField(), TYPED.message);
    proposeButton().focus();
    await user.keyboard('{Enter}');
    expect(screen.getByText(copy.timezone.propose.added)).toBeVisible();
    const sentMessage = `${TYPED.message}\n${LINE}`;

    sendButton().focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(wire.calls()).toBe(1));
    expect(wire.posts).toEqual([{ ...SENT_FIELDS, message: sentMessage }]);

    await wire.release(STORAGE_FAILURE.status, STORAGE_FAILURE.body);
    await waitFor(() => expect(sendButton()).toBeTruthy());
    expect(messageField()).toHaveValue(sentMessage);
    sendButton().focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(wire.calls()).toBe(2));

    expect(wire.posts[1]).toEqual({ ...SENT_FIELDS, message: sentMessage });
    expect(occurrences(wire.posts[1]?.message ?? '', LINE)).toBe(1);
  });
});

describe('the send lock when the form goes away mid-send', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is released when the form unmounts before the request settles', async () => {
    const user = setupUser();
    const wire = barrier();
    const { unmount } = render(<ContactForm copy={copy} chrome={contactChrome[SITE_LOCALE.en]} />);
    await fillAndSend(user);
    await waitFor(() => expect(wire.calls()).toBe(1));
    expect(messageStore.isSending()).toBe(true);

    unmount();

    expect(messageStore.isSending()).toBe(false);
  });
});
