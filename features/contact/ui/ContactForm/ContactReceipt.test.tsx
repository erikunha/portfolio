import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { contactCopy } from '@/content/contact-copy';
import { SITE_LOCALE } from '@/content/site-locale';
import { ContactReceipt } from './ContactReceipt';

const AT = new Date('2026-11-08T12:42:00Z');
const copy = contactCopy[SITE_LOCALE.en];
const text = copy.success.receipt;

describe('ContactReceipt', () => {
  let mounted: MountedClient | undefined;

  async function open() {
    mounted = await mountClient(createElement(ContactReceipt, { copy, receipt: { at: AT } }));
    return mounted.container;
  }

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
  });

  it('shows the send time as a machine-readable timestamp', async () => {
    const container = await open();
    const time = within(container).getByRole('time');
    expect(time).toHaveAttribute('datetime', AT.toISOString());
    expect(time).toHaveTextContent(/\d{4}.*\d{2}:\d{2}/);
  });

  it('labels the timestamp with the at marker', async () => {
    const container = await open();
    expect(within(container).getByRole('term')).toHaveTextContent(text.atLabel);
    const definition = within(container).getByRole('definition');
    expect(within(definition).getByRole('time')).toBeVisible();
  });

  it('offers no control, no reference and no erase affordance', async () => {
    const container = await open();
    expect(within(container).queryAllByRole('button')).toHaveLength(0);
    expect(within(container).queryAllByRole('link')).toHaveLength(0);
    const time = within(container).getByRole('time');
    expect(container.textContent).toBe(`${text.atLabel}${time.textContent}`);
    expect(within(container).queryByRole('status')).not.toBeInTheDocument();
    expect(within(container).queryByRole('code')).not.toBeInTheDocument();
  });
});
