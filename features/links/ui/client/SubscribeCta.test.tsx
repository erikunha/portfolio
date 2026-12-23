import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setupUser } from '@/tests/support/user';
import { SubscribeCta } from './SubscribeCta.client';

const SUBSCRIBE_HREF = 'https://www.youtube.com/channel/x?sub_confirmation=1';
const VIDEOS_HREF = 'https://www.youtube.com/channel/x/videos';

function renderCta() {
  return render(
    <SubscribeCta
      href={SUBSCRIBE_HREF}
      subscribedHref={VIDEOS_HREF}
      subscribeLabel="inscrever-se no canal"
      subscribedLabel="ver os últimos vídeos"
      outboundId="inscrever"
      newTabHint="abre em uma nova guia"
    />,
  );
}

describe('SubscribeCta', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('offers the subscribe action to a first-time visitor', () => {
    renderCta();
    const link = screen.getByRole('link', { name: /inscrever-se no canal/ });
    expect(within(link).getByText('inscrever-se no canal', { exact: true })).toBeVisible();
    expect(link.getAttribute('href')).toBe(SUBSCRIBE_HREF);
  });

  it('switches to the latest-videos action after the visitor subscribes', async () => {
    renderCta();
    const user = setupUser();
    await user.click(screen.getByRole('link', { name: /inscrever-se no canal/ }));

    const link = screen.getByRole('link', { name: /ver os últimos vídeos/ });
    expect(within(link).getByText('ver os últimos vídeos', { exact: true })).toBeVisible();
    expect(link.getAttribute('href')).toBe(VIDEOS_HREF);
  });

  it('records the subscription so a return visit skips the ask', async () => {
    renderCta();
    const user = setupUser();
    await user.click(screen.getByRole('link', { name: /inscrever-se no canal/ }));
    expect(localStorage.getItem('links.subscribed')).toBe('1');
  });

  it('remembers the subscription across a reload', () => {
    localStorage.setItem('links.subscribed', '1');
    renderCta();
    const link = screen.getByRole('link', { name: /ver os últimos vídeos/ });
    expect(within(link).getByText('ver os últimos vídeos', { exact: true })).toBeVisible();
  });

  it('opens the channel in a new tab without leaking the opener', () => {
    renderCta();
    const link = screen.getByRole('link', { name: /inscrever-se no canal/ });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  it('is marked outbound so the page shows the same loading feedback as every other link', () => {
    renderCta();
    expect(
      screen.getByRole('link', { name: /inscrever-se no canal/ }).getAttribute('data-outbound'),
    ).toBe('inscrever');
  });

  it('shows exactly one of the two labels at a time', async () => {
    const { container } = renderCta();
    const subscribe = screen.getByRole('link', { name: /inscrever-se no canal/ });
    expect(within(subscribe).getByText('inscrever-se no canal', { exact: true })).toBeVisible();
    expect(container.textContent).not.toContain('ver os últimos vídeos');
    const user = setupUser();
    await user.click(screen.getByRole('link', { name: /inscrever-se no canal/ }));
    const subscribed = screen.getByRole('link', { name: /ver os últimos vídeos/ });
    expect(within(subscribed).getByText('ver os últimos vídeos', { exact: true })).toBeVisible();
    expect(container.textContent).not.toContain('inscrever-se no canal');
  });
});
