import { act, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setupUser } from '@/tests/support/user';
import { SubscribeCta } from './SubscribeCta.client';

const STORAGE_KEY = 'links.subscribed';
const SUBSCRIBE_LABEL = 'inscrever-se no canal';
const SUBSCRIBED_LABEL = 'ver os últimos vídeos';

const props = {
  href: 'https://www.youtube.com/channel/x?sub_confirmation=1',
  subscribedHref: 'https://www.youtube.com/channel/x/videos',
  subscribeLabel: SUBSCRIBE_LABEL,
  subscribedLabel: SUBSCRIBED_LABEL,
  outboundId: 'inscrever',
  newTabHint: 'abre em uma nova guia',
};

function expectVisibleLabel(link: HTMLElement, label: string) {
  const text = within(link).getByText(label, { exact: true });
  expect(text).toBeVisible();
  expect(text.textContent).toBe(label);
}

describe('SubscribeCta stored state', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders the idle label on the server even when a subscription is stored', () => {
    localStorage.setItem(STORAGE_KEY, '1');
    const html = renderToString(<SubscribeCta {...props} />);
    expect(html).toContain(`<span>${SUBSCRIBE_LABEL}</span>`);
    expect(html).not.toContain(`<span>${SUBSCRIBED_LABEL}</span>`);
  });

  it('hydrates server markup without a mismatch and then shows the stored subscription', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const host = document.createElement('div');
    document.body.appendChild(host);
    host.innerHTML = renderToString(<SubscribeCta {...props} />);
    localStorage.setItem(STORAGE_KEY, '1');

    await act(async () => {
      hydrateRoot(host, <SubscribeCta {...props} />);
    });

    expectVisibleLabel(
      within(host).getByRole('link', { name: new RegExp(SUBSCRIBED_LABEL) }),
      SUBSCRIBED_LABEL,
    );
    expect(errors).not.toHaveBeenCalled();
    host.remove();
  });

  it('follows a subscription stored by another tab', async () => {
    render(<SubscribeCta {...props} />);
    expectVisibleLabel(
      screen.getByRole('link', { name: new RegExp(SUBSCRIBE_LABEL) }),
      SUBSCRIBE_LABEL,
    );

    await act(async () => {
      localStorage.setItem(STORAGE_KEY, '1');
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: '1' }));
    });

    expectVisibleLabel(
      screen.getByRole('link', { name: new RegExp(SUBSCRIBED_LABEL) }),
      SUBSCRIBED_LABEL,
    );
  });

  it('falls back to the idle label when storage access throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<SubscribeCta {...props} />);
    expectVisibleLabel(
      screen.getByRole('link', { name: new RegExp(SUBSCRIBE_LABEL) }),
      SUBSCRIBE_LABEL,
    );
  });

  it('still switches to the latest-videos action when the storage write is blocked', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    render(<SubscribeCta {...props} />);
    const user = setupUser();
    await user.click(screen.getByRole('link', { name: new RegExp(SUBSCRIBE_LABEL) }));
    expectVisibleLabel(
      screen.getByRole('link', { name: new RegExp(SUBSCRIBED_LABEL) }),
      SUBSCRIBED_LABEL,
    );
  });
});
