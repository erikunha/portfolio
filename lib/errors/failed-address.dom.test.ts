import { beforeEach, describe, expect, it } from 'vitest';
import { UNMARK_FAILED_ADDRESS_SCRIPT } from './failed-address';

const address = () => window.location.href.replace(window.location.origin, '');

describe('the script a loading page runs', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it.each([
    ['/?error=1', '/'],
    ['/pt?error=1#sec-projects', '/pt#sec-projects'],
    ['/?error', '/?error'],
    ['/?error=12', '/?error=12'],
    ['/?utm_source=x', '/?utm_source=x'],
  ])('shows %s as %s', (opened, shown) => {
    window.history.replaceState(null, '', opened);
    const entries = window.history.length;

    new Function(UNMARK_FAILED_ADDRESS_SCRIPT)();

    expect(address()).toBe(shown);
    expect(window.history.length).toBe(entries);
  });
});
