import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteErrorPage } from '@/app/_composition/RouteErrorPage.client';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

describe('the report line of the route error page', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    pathname = '/';
  });

  it.each([
    ['/', /\] report: sending not confirmed$/],
    ['/pt', /\] relatório: envio não confirmado$/],
  ])('says the sending is not confirmed when the report fails on %s', async (path, line) => {
    pathname = path;
    render(<RouteErrorPage error={new Error(`boom on ${path}`)} retry={vi.fn()} />);
    await act(async () => undefined);

    expect(screen.getByText(line)).toBeInTheDocument();
  });
});
