import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { footerContent } from '@/content/footer';
import { SITE_LOCALE } from '@/content/site-locale';
import { addRef, listRefs, removeRef } from '@/lib/state/request-refs.client';
import { Footer } from './';

const A = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
const B = '0b9d11e4-7c2a-4f6e-8e0d-2a6b9f3c1d55';
const copy = footerContent[SITE_LOCALE.en].receipt;

describe('footer session receipt', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    for (const ref of listRefs()) removeRef(ref);
  });
  afterEach(() => {
    cleanup();
    for (const ref of listRefs()) removeRef(ref);
    vi.unstubAllGlobals();
  });

  it('shows nothing before any request', () => {
    const { container, queryByText } = render(<Footer locale={SITE_LOCALE.en} />);
    expect(screen.queryByTestId('footer-receipt')).toBeNull();
    expect(queryByText(copy.label)).toBeNull();
    expect(container.textContent).not.toContain(copy.label);
  });

  it('shows a recorded-request status, without the request id, after a request is made', () => {
    const { queryByText } = render(<Footer locale={SITE_LOCALE.en} />);
    act(() => addRef(A));
    const receipt = screen.getByTestId('footer-receipt');
    expect(receipt).toContainElement(queryByText(copy.label));
    expect(receipt?.textContent).toContain(copy.label);
    expect(receipt?.textContent).not.toContain(A);
    act(() => addRef(B));
    expect(receipt?.textContent).not.toContain(A);
    expect(screen.getByTestId('footer-receipt').textContent).not.toContain(B);
  });

  it('reads the receipt of a request made before this page mounted', () => {
    addRef(A);
    const { queryByText } = render(<Footer locale={SITE_LOCALE.en} />);
    const receipt = screen.getByTestId('footer-receipt');
    expect(receipt).toContainElement(queryByText(copy.label));
    expect(receipt?.textContent).toContain(copy.label);
    expect(receipt?.textContent).not.toContain(A);
  });

  it('stays while a request is remembered, then goes away when the last one is forgotten', () => {
    addRef(A);
    addRef(B);
    const { queryByText } = render(<Footer locale={SITE_LOCALE.en} />);
    act(() => removeRef(B));
    expect(queryByText(copy.label)).not.toBeNull();
    act(() => removeRef(A));
    expect(screen.queryByTestId('footer-receipt')).toBeNull();
    expect(queryByText(copy.label)).toBeNull();
  });

  it('renders no request id and no copy control', () => {
    addRef(A);
    const { container, queryByText } = render(<Footer locale={SITE_LOCALE.en} />);
    const receipt = screen.getByTestId('footer-receipt');
    expect(receipt).toContainElement(queryByText(copy.label));
    expect(receipt?.querySelector('code')).toBeNull();
    expect(receipt?.querySelector('button')).toBeNull();
    expect(container.textContent).not.toContain(A);
  });

  it('does not render a receipt on the server, so hydration cannot mismatch', async () => {
    addRef(A);
    const { renderToStaticMarkup } = await import('react-dom/server');
    expect(renderToStaticMarkup(<Footer locale={SITE_LOCALE.en} />)).not.toContain(A);
  });

  it('has a Portuguese label', () => {
    expect(footerContent[SITE_LOCALE.pt].receipt.label).not.toBe(copy.label);
  });
});
