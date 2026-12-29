import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const { default: GlobalError } = await import('./global-error');

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('loads the address when the retry of the root error page brings the same failure back', async () => {
  const replace = vi.fn();
  vi.stubGlobal('location', { pathname: '/pt', search: '', hash: '#sec-guitar', replace });
  const retry = vi.fn();
  const failed = <GlobalError error={new Error('Connection closed.')} retry={retry} />;
  const { rerender } = render(failed, { container: document });
  await userEvent.click(screen.getByRole('button', { name: /Try again|Tente de novo/ }));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(replace).not.toHaveBeenCalled();
  rerender(<GlobalError {...failed.props} />);
  expect(replace).toHaveBeenCalledExactlyOnceWith('/pt#sec-guitar');
});
