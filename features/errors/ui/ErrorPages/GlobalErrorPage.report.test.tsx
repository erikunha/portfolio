import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/instrumentation-client';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';

const send = vi.fn();

const reports = () =>
  send.mock.calls
    .filter(([url]) => url === '/api/log')
    .map(([, init]) => JSON.parse(init.body).message as string);

const throwUncaught = (message: string) =>
  window.dispatchEvent(new ErrorEvent('error', { message, error: new Error(message) }));

describe('error reports from startup on', () => {
  beforeEach(() => {
    send.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', send);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports an uncaught error before hydration once', () => {
    throwUncaught('broke before hydration');

    expect(reports()).toEqual(['broke before hydration']);
  });

  it('reports an uncaught error after the shell hydrates once', async () => {
    await import('@/features/chrome/ui/AppShell/AppShell.client');

    throwUncaught('broke after hydration');

    expect(reports()).toEqual(['broke after hydration']);
  });

  it('reports the failure behind the root failure screen once', async () => {
    render(<GlobalErrorPage error={new Error('root broke')} retry={vi.fn()} />, {
      container: document,
    });

    await waitFor(() => expect(reports()).toEqual(['[GlobalError] root broke']));
  });
});
