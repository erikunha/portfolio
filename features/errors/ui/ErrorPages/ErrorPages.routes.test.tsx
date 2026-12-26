import { act, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteErrorPage } from '@/app/_composition/RouteErrorPage.client';
import NotFound, { metadata } from '@/app/(en)/[...missing]/not-found';
import { errorsContent } from '@/content/errors';
import { ErrorsContentSchema } from '@/content/errors.schema';
import { SITE_LOCALE } from '@/content/site-locale';
import { EMAIL_ADDRESS } from '@/content/social-urls';
import { ellipsizeRef } from '@/features/errors/ui/ErrorPages/ErrorPages.client';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';
import { setupUser } from '@/tests/support/user';

const ERROR_BRIDGE_STATE_KEY = Symbol.for('erikunha.dev/error-bridge');
const SECRET_STACK = 'at secretInternalFrame (/srv/app/internal.ts:1:1)';

function makeError(digest?: string): Error & { digest?: string } {
  const error: Error & { digest?: string } = new Error('boom');
  error.stack = SECRET_STACK;
  if (digest) error.digest = digest;
  return error;
}

describe('errors content', () => {
  it('rejects a protocol-relative suggestion href', () => {
    const bad = structuredClone(errorsContent[SITE_LOCALE.en]);
    bad.notFound.suggestions[0] = { label: 'x', href: '//evil.example' };
    expect(ErrorsContentSchema.safeParse(bad).success).toBe(false);
  });
});

describe('NotFound', () => {
  it('renders inside the shared shell: one banner with the menu, MOTION and the brand icon', () => {
    render(<NotFound />);
    const banners = screen.getAllByRole('banner');

    expect(banners, 'the home topbar and the mobile title bar, no third error bar').toHaveLength(2);
    const [topbar, mobileBar] = banners as [HTMLElement, HTMLElement];
    expect(within(topbar).getByRole('button', { name: 'Open menu' })).toBeTruthy();
    expect(within(mobileBar).getByRole('button', { name: 'Open menu' })).toBeTruthy();
    expect(
      within(topbar)
        .getAllByRole('link')
        .some((link) => link.getAttribute('href') === '/'),
    ).toBe(true);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main').id).toBe('main-content');
    expect(screen.getAllByRole('link', { name: 'Skip to main content' })).toHaveLength(1);
  });

  it('renders the 404 heading, the command line and every suggestion as a link', () => {
    render(<NotFound />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('404');
    const { pathFallback } = errorsContent[SITE_LOCALE.en].notFound;
    expect(
      screen.getByText(`bash: ${pathFallback}: no such file or directory`, { exact: false }),
    ).not.toBeNull();
    for (const item of errorsContent[SITE_LOCALE.en].notFound.suggestions) {
      expect(
        within(screen.getByRole('main'))
          .getByRole('link', { name: item.label })
          .getAttribute('href'),
      ).toBe(item.href);
    }
    expect(
      within(screen.getByRole('main'))
        .getByRole('link', { name: errorsContent[SITE_LOCALE.en].notFound.home.label })
        .getAttribute('href'),
    ).toBe('/');
  });

  it('moves focus to the heading so the new page is announced', async () => {
    render(<NotFound />);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })),
    );
  });

  it('titles the document from content', () => {
    expect(metadata.title).toBe(errorsContent[SITE_LOCALE.en].notFound.metaTitle);
  });
});

const LONG_DIGEST = '4d2c91aa7b30e8aa';

describe('RouteErrorPage', () => {
  beforeEach(() => {
    Reflect.deleteProperty(window, ERROR_BRIDGE_STATE_KEY);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders inside the shared shell', () => {
    render(<RouteErrorPage error={makeError()} retry={vi.fn()} />);

    const banners = screen.getAllByRole('banner');
    expect(banners).toHaveLength(2);
    expect(
      within(banners[0] as HTMLElement).getByRole('button', { name: 'Open menu' }),
    ).toBeTruthy();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('main').id).toBe('main-content');
  });

  it('calls retry when Try again is pressed', async () => {
    const user = setupUser();
    const retry = vi.fn();
    render(<RouteErrorPage error={makeError()} retry={retry} />);
    await user.click(
      screen.getByRole('button', { name: errorsContent[SITE_LOCALE.en].serverError.retryLabel }),
    );
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('reports through the log endpoint and never renders the stack', () => {
    const { container } = render(<RouteErrorPage error={makeError()} retry={vi.fn()} />);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetch).mock.calls[0] ?? [];
    expect(url).toBe('/api/log');
    expect(JSON.parse(String((init as RequestInit).body)).message).toContain('boom');
    expect(container.textContent).not.toContain('secretInternalFrame');
    expect(container.textContent).not.toContain('boom');
  });

  it('shows the digest reference only when one exists and copies it', async () => {
    const user = setupUser();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const { unmount } = render(<RouteErrorPage error={makeError()} retry={vi.fn()} />);
    expect(
      screen.queryByRole('button', {
        name: errorsContent[SITE_LOCALE.en].serverError.copyAriaLabel,
      }),
    ).toBeNull();
    unmount();

    render(<RouteErrorPage error={makeError('7F3A9C')} retry={vi.fn()} />);
    await user.click(
      screen.getByRole('button', { name: errorsContent[SITE_LOCALE.en].serverError.copyAriaLabel }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('7F3A9C'));
    await waitFor(() =>
      expect(within(screen.getByRole('main')).getByRole('status').textContent).toBe(
        errorsContent[SITE_LOCALE.en].serverError.copiedAnnouncement,
      ),
    );
  });

  const copyContent = errorsContent[SITE_LOCALE.en].serverError;
  const region = () => within(screen.getByRole('main')).getByRole('status');
  const pressCopy = (user: ReturnType<typeof setupUser>) =>
    user.click(screen.getByRole('button', { name: copyContent.copyAriaLabel }));

  it('shows the copy confirmation on screen', async () => {
    const user = setupUser();
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    render(<RouteErrorPage error={makeError(LONG_DIGEST)} retry={vi.fn()} />);
    await pressCopy(user);
    await waitFor(() => expect(region().textContent).toBe(copyContent.copiedAnnouncement));
    expect(region().getAttribute('class')).toBe('err-ref-status');
  });

  it('shows the whole reference when the copy is refused', async () => {
    const user = setupUser();
    const writeText = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<RouteErrorPage error={makeError(LONG_DIGEST)} retry={vi.fn()} />);
    await pressCopy(user);
    await waitFor(() =>
      expect(region().textContent).toBe(`${copyContent.refLabel} ${LONG_DIGEST}`),
    );
    expect(region().getAttribute('class')).toBe('err-ref-status');
  });

  it('shows the whole reference without a clipboard', async () => {
    const user = setupUser();
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    render(<RouteErrorPage error={makeError(LONG_DIGEST)} retry={vi.fn()} />);
    await pressCopy(user);
    await waitFor(() =>
      expect(region().textContent).toBe(`${copyContent.refLabel} ${LONG_DIGEST}`),
    );
    expect(region().getAttribute('class')).toBe('err-ref-status');
  });

  it('shows a markup-shaped digest as text', async () => {
    const user = setupUser();
    const digest = '<img src=x onerror=alert(1)>';
    const writeText = vi.fn().mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<RouteErrorPage error={makeError(digest)} retry={vi.fn()} />);
    await pressCopy(user);
    await waitFor(() => expect(region().textContent).toContain(digest));
    expect(screen.queryByRole('img')).toBeNull();
  });
});

const ELAPSED_MS = 12004.6;

describe('RouteErrorPage panic layout', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stamps the boot lines with the real elapsed seconds, rounded to milliseconds', () => {
    vi.spyOn(performance, 'now').mockReturnValue(ELAPSED_MS);
    render(<RouteErrorPage error={makeError()} retry={vi.fn()} />);
    const copy = errorsContent[SITE_LOCALE.en].serverError;
    expect(screen.getByText(`[ 12.005 ] ${copy.bootRender}`)).not.toBeNull();
    expect(screen.getByText(`[ 12.005 ] ${copy.bootReport}`)).not.toBeNull();
  });

  it('keeps the announced alert to the message, not the log lines', () => {
    render(<RouteErrorPage error={makeError()} retry={vi.fn()} />);
    const copy = errorsContent[SITE_LOCALE.en].serverError;
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain(copy.message);
    expect(
      screen.getByText(copy.bootRender, { exact: false }).closest('[aria-hidden]'),
    ).not.toBeNull();
  });

  it('ellipsizes a long reference, keeps the full id in the title and copies the full id', async () => {
    const user = setupUser();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<RouteErrorPage error={makeError(LONG_DIGEST)} retry={vi.fn()} />);
    const code = screen.getByText('4d2c...e8aa');
    expect(code.getAttribute('title')).toBe(LONG_DIGEST);
    await user.click(
      screen.getByRole('button', { name: errorsContent[SITE_LOCALE.en].serverError.copyAriaLabel }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LONG_DIGEST));
  });

  it('shows a short reference whole', () => {
    render(<RouteErrorPage error={makeError('7F3A9C')} retry={vi.fn()} />);
    expect(screen.getByText('7F3A9C').getAttribute('title')).toBe('7F3A9C');
  });
});

describe('ellipsizeRef', () => {
  it.each([
    ['abcd1234567', 'abcd1234567'],
    ['abcd12345678', 'abcd...5678'],
  ])('turns %s into %s', (id, short) => {
    expect(ellipsizeRef(id)).toBe(short);
  });
});

describe('GlobalErrorPage', () => {
  beforeEach(async () => {
    await vi.dynamicImportSettled();
    Reflect.deleteProperty(window, ERROR_BRIDGE_STATE_KEY);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  });
  afterEach(async () => {
    await act(() => vi.dynamicImportSettled());
    vi.unstubAllGlobals();
  });

  it.each([null, undefined, 'boom', 42])('still renders when %s is thrown', (thrown) => {
    render(<GlobalErrorPage error={thrown as unknown as Error} retry={vi.fn()} />, {
      container: document,
    });
    const copy = errorsContent[SITE_LOCALE.en].serverError;
    expect(screen.getByRole('button', { name: copy.retryLabel })).toBeTruthy();
  });

  it('shows the whole digest as text in the reference block', () => {
    render(<GlobalErrorPage error={makeError(LONG_DIGEST)} retry={vi.fn()} />, {
      container: document,
    });
    const code = screen.getByText(LONG_DIGEST);
    expect(code.tagName).toBe('CODE');
    expect(code.parentElement?.getAttribute('class')).toBe('err-ref');
  });

  it('ends the page at the ways out when there is no digest', async () => {
    render(<GlobalErrorPage error={makeError()} retry={vi.fn()} />, { container: document });
    await act(() => vi.dynamicImportSettled());
    const copy = errorsContent[SITE_LOCALE.en].serverError;
    expect(screen.getByRole('main').textContent).toBe(
      `${copy.code}${copy.message}${copy.retryLabel}${copy.home.label}email ${EMAIL_ADDRESS}`,
    );
  });

  it('reports each error once, even when Strict Mode runs the effect twice', async () => {
    const error = makeError(LONG_DIGEST);
    const page = (
      <StrictMode>
        <GlobalErrorPage error={error} retry={vi.fn()} />
      </StrictMode>
    );
    const { rerender } = render(page, { container: document });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    rerender(page);
    await act(() => vi.dynamicImportSettled());

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetch).mock.calls[0] ?? [];
    expect(url).toBe('/api/log');
    const payload = JSON.parse(String((init as RequestInit).body));
    expect(payload.message).toBe('[GlobalError] boom');
    expect(payload.digest).toBe(LONG_DIGEST);
  });

  it('renders its own html and body with a retry control and a way home', () => {
    const markup = renderToStaticMarkup(<GlobalErrorPage error={makeError()} retry={vi.fn()} />);
    expect(markup.startsWith('<html')).toBe(true);
    expect(markup).toContain('<body');
    expect(markup).toContain(errorsContent[SITE_LOCALE.en].serverError.retryLabel);
    expect(markup).toContain(`href="${errorsContent[SITE_LOCALE.en].serverError.home.href}"`);
    expect(markup).not.toContain('secretInternalFrame');
  });
});

describe.each([
  ['app/(en)/error.tsx', () => import('@/app/(en)/error')],
  ['app/(pt)/error.tsx', () => import('@/app/(pt)/error')],
])('%s', (_name, load) => {
  it('loads the 500 page on demand and still renders it for a route error', async () => {
    const { default: RouteError } = await load();
    render(<RouteError error={makeError()} retry={() => undefined} />);
    expect(
      await screen.findByText(errorsContent[SITE_LOCALE.en].serverError.message),
      'the lazy route error page must resolve to the full 500 page',
    ).toBeTruthy();
  });
});
