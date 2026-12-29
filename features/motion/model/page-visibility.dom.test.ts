import { afterEach, expect, it, vi } from 'vitest';
import { SCROLL_LOCK_ATTRIBUTE } from '@/lib/dom/events';
import { watchPageVisibility } from './page-visibility';

const root = document.documentElement;

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  Reflect.deleteProperty(document, 'hidden');
  root.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
  root.removeAttribute('data-crt-level');
});

it('reports the current page visibility and ignores unrelated root updates', async () => {
  const report = vi.fn();
  const stop = watchPageVisibility(report);
  try {
    expect(report.mock.calls, 'initial visibility is synchronous').toEqual([[true]]);
    root.setAttribute('data-crt-level', '1');
    await Promise.resolve();
    expect(report, 'a level change is unrelated to page visibility').toHaveBeenCalledTimes(1);
    root.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    await Promise.resolve();
    expect(report, 'the menu covers the page').toHaveBeenLastCalledWith(false);
    setHidden(true);
    setHidden(false);
    expect(
      report,
      'returning to the tab behind the menu keeps it covered',
    ).toHaveBeenLastCalledWith(false);
    root.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
    await Promise.resolve();
    expect(report, 'the visible tab is uncovered').toHaveBeenLastCalledWith(true);
  } finally {
    stop();
  }
});

it('stops reporting queued mutations and tab changes after disposal', async () => {
  const report = vi.fn();
  const stop = watchPageVisibility(report);
  root.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
  stop();
  setHidden(true);
  await Promise.resolve();
  expect(report, 'only the initial notification survives disposal').toHaveBeenCalledTimes(1);
});
