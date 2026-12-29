import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FAILED_ADDRESS_MARK } from './failed-address';
import { useRetryFailedPage } from './retry-failed-page';

const serverError = () => Object.assign(new Error('boom'), { digest: '123' });

function addressAt(path: string) {
  window.history.replaceState(null, '', path);
  const replace = vi.fn();
  const { pathname, search, hash } = window.location;
  vi.stubGlobal('location', { pathname, search, hash, replace });
  return replace;
}

function failedPage(error: unknown) {
  const retry = vi.fn();
  const page = renderHook((shown: unknown) => useRetryFailedPage(shown, retry), {
    initialProps: error,
  });
  return { retry, press: () => act(() => page.result.current()), showAgain: page.rerender };
}

describe('retry of a failed page', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('renders again in place when the browser threw', () => {
    const replace = addressAt('/#sec-guitar');
    const { retry, press } = failedPage(new Error('boom'));
    press();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it('loads the address again when the retry in place brings the same failure back', () => {
    const replace = addressAt('/#sec-guitar');
    const error = new Error('Connection closed.');
    const { press, showAgain } = failedPage(error);
    press();
    showAgain(error);
    expect(replace).toHaveBeenCalledExactlyOnceWith('/#sec-guitar');
  });

  it('stays on the page when the retry in place meets another failure', () => {
    const replace = addressAt('/#sec-guitar');
    const { press, showAgain } = failedPage(new Error('boom'));
    press();
    showAgain(new Error('boom'));
    expect(replace).not.toHaveBeenCalled();
  });

  it('stays on the page when the failure is drawn again before anyone retries', () => {
    const replace = addressAt('/#sec-guitar');
    const error = new Error('boom');
    failedPage(error).showAgain(error);
    expect(replace).not.toHaveBeenCalled();
  });

  it.each([
    ['a clean address', '/pt#sec-guitar'],
    ['a marked address', `/pt${FAILED_ADDRESS_MARK}#sec-guitar`],
  ])('loads the address and its section again when the server threw, from %s', (_, path) => {
    const replace = addressAt(path);
    const { retry, press } = failedPage(serverError());
    press();
    expect(replace).toHaveBeenCalledExactlyOnceWith('/pt#sec-guitar');
    expect(retry).not.toHaveBeenCalled();
  });

  it('preserves the query and the section when reloading after a server error', () => {
    const path = '/pt?ref=project%20list&view=all#sec-guitar';
    const replace = addressAt(path);
    failedPage(serverError()).press();
    expect(replace).toHaveBeenCalledExactlyOnceWith(path);
  });

  it('leaves the marked address behind, so the load is a new document', () => {
    const replace = addressAt('/pt#sec-guitar');
    const replaceState = vi.spyOn(window.history, 'replaceState');
    failedPage(serverError()).press();
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(
      null,
      '',
      `/pt${FAILED_ADDRESS_MARK}#sec-guitar`,
    );
    expect(replaceState).toHaveBeenCalledBefore(replace);
  });
});
