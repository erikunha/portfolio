import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { setupUser } from '@/tests/support/user';
import { ContactResult } from './ContactResult';
import { CONTACT_STATUS } from './useContactSubmit';

const copy = contactCopy[SITE_LOCALE.en];

describe('ContactResult', () => {
  let mounted: MountedClient | undefined;

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
  });

  async function show(props: {
    status: typeof CONTACT_STATUS.SUCCESS | typeof CONTACT_STATUS.QUEUED;
    receipt?: { at: Date } | null;
    onDismiss?: () => void;
  }) {
    mounted = await mountClient(
      createElement(ContactResult, {
        copy,
        status: props.status,
        receipt: props.receipt ?? null,
        onDismiss: props.onDismiss ?? (() => undefined),
      }),
    );
    return mounted.container;
  }

  it('announces a delivered message and takes focus', async () => {
    const container = await show({ status: CONTACT_STATUS.SUCCESS });
    const panel = within(container).getByRole('status');
    expect(panel).toBeVisible();
    expect(panel.textContent).toContain(copy.success.title);
    expect(panel.textContent).toContain(copy.success.message);
    expect(panel).toHaveFocus();
    expect(within(container).queryByText(copy.queued.title)).not.toBeInTheDocument();
  });

  it('shows the receipt only when a ref came back', async () => {
    const without = await show({ status: CONTACT_STATUS.SUCCESS });
    expect(within(without).queryByRole('time')).not.toBeInTheDocument();
    mounted?.unmount();

    const withRef = await show({
      status: CONTACT_STATUS.SUCCESS,
      receipt: { at: new Date('2026-11-08T12:42:00Z') },
    });
    expect(within(withRef).getByRole('time')).toBeVisible();
  });

  it('announces a queued message with the faster-contact link and takes focus', async () => {
    const container = await show({ status: CONTACT_STATUS.QUEUED });
    const panel = within(container).getByRole('status');
    expect(panel).toBeVisible();
    expect(panel.textContent).toContain(copy.queued.title);
    expect(within(panel).getByRole('link')).toHaveAttribute('href', copy.queued.linkHref);
    expect(panel).toHaveFocus();
    expect(within(container).queryByText(copy.success.title)).not.toBeInTheDocument();
  });

  it.each([CONTACT_STATUS.SUCCESS, CONTACT_STATUS.QUEUED])(
    'leaves a reader who is typing elsewhere where they are (%s)',
    async (status) => {
      const elsewhere = document.createElement('input');
      document.body.append(elsewhere);
      elsewhere.focus();

      const container = await show({ status });

      expect(within(container).getByRole('status')).toBeVisible();
      expect(elsewhere).toHaveFocus();
      elsewhere.remove();
    },
  );

  it('renders no request id line in the queued state', async () => {
    const container = await show({ status: CONTACT_STATUS.QUEUED });
    const { title, message, fasterLabel, linkLabel, linkGlyph } = copy.queued;
    expect(within(container).getByRole('status').textContent).toBe(
      `${title}${message}${fasterLabel} ${linkLabel} ${linkGlyph}${copy.dismiss.label}`,
    );
    expect(within(container).queryByRole('code')).not.toBeInTheDocument();
  });

  it.each([CONTACT_STATUS.SUCCESS, CONTACT_STATUS.QUEUED])(
    'puts the dismiss button at the far right of the action row (%s)',
    async (status) => {
      const onDismiss = vi.fn();
      const container = await show({ status, onDismiss });
      const user = setupUser();
      const button = within(container).getByRole('button', { name: copy.dismiss.aria });
      const row = button.parentElement;

      expect(button.textContent).toBe(copy.dismiss.label);
      expect(row?.lastElementChild).toBe(button);
      expect(row?.firstElementChild?.textContent?.trim()).not.toBe('');

      await user.click(button);
      expect(onDismiss).toHaveBeenCalledOnce();
    },
  );

  it('keeps the faster contact link on the left of the queued action row', async () => {
    const container = await show({ status: CONTACT_STATUS.QUEUED });
    const button = within(container).getByRole('button', { name: copy.dismiss.aria });
    const link = within(container).getByRole('link');
    const row = button.parentElement;

    expect(row?.firstElementChild).toHaveTextContent(copy.queued.fasterLabel);
    expect(row?.firstElementChild).toContainElement(link);
  });
});
