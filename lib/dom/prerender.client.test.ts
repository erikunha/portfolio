// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createElement, Fragment, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { AfterActivation, afterActivation } from './prerender.client';

const PRERENDERING_CHANGE = 'prerenderingchange';
const CHILD_TEST_ID = 'gated-child';
const analyticsMounts = vi.fn();
const speedInsightsMounts = vi.fn();

vi.mock('@vercel/analytics/next', () => ({
  Analytics: () => {
    analyticsMounts();
    return null;
  },
}));
vi.mock('@vercel/speed-insights/next', () => ({
  SpeedInsights: () => {
    speedInsightsMounts();
    return null;
  },
}));
vi.mock('next/font/local', () => ({ default: () => ({ variable: 'font-var' }) }));
vi.mock('@/features/motion/ui/GlobalMotion', () => ({ GlobalMotion: () => null }));
vi.mock('@/features/measured/ui/VitalsReporter', () => ({ VitalsReporter: () => null }));
vi.mock('@/components/NoscriptBar', () => ({ NoscriptBar: () => null }));

function setPrerendering(value: boolean) {
  Object.defineProperty(document, 'prerendering', { configurable: true, get: () => value });
}

function activate() {
  act(() => {
    setPrerendering(false);
    document.dispatchEvent(new Event(PRERENDERING_CHANGE));
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  analyticsMounts.mockClear();
  speedInsightsMounts.mockClear();
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, 'prerendering');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('afterActivation', () => {
  it('runs at once on an ordinary load', () => {
    const run = vi.fn();
    afterActivation(run);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('waits for prerenderingchange while prerendering and then runs exactly once', () => {
    setPrerendering(true);
    const run = vi.fn();
    afterActivation(run);
    expect(run).not.toHaveBeenCalled();

    document.dispatchEvent(new Event(PRERENDERING_CHANGE));
    expect(run).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event(PRERENDERING_CHANGE));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('never runs once cancelled before activation', () => {
    setPrerendering(true);
    const run = vi.fn();
    const cancel = afterActivation(run);
    cancel();
    document.dispatchEvent(new Event(PRERENDERING_CHANGE));
    expect(run).not.toHaveBeenCalled();
  });
});

describe('AfterActivation', () => {
  const child = () => createElement('span', { 'data-testid': CHILD_TEST_ID });

  it('renders its children on an ordinary load', () => {
    const view = render(createElement(AfterActivation, null, child()));
    expect(view.queryByTestId(CHILD_TEST_ID)).not.toBeNull();
  });

  it('renders nothing while prerendering and its children once activated', () => {
    setPrerendering(true);
    const view = render(createElement(AfterActivation, null, child()));
    expect(view.queryByTestId(CHILD_TEST_ID)).toBeNull();

    activate();
    expect(view.queryByTestId(CHILD_TEST_ID)).not.toBeNull();
  });
});

async function mountShellBody(): Promise<void> {
  const { RootShell } = await import('@/app/_composition/RootShell');
  const body = RootShell({ locale: SITE_LOCALE.en, children: null }) as ReactElement<{
    children: unknown;
  }>;
  render(createElement(Fragment, null, body.props.children as never));
}

describe('RootShell browser analytics', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL', '1');
  });

  it('mounts Vercel Analytics and Speed Insights on an ordinary load', async () => {
    await mountShellBody();
    expect(analyticsMounts).toHaveBeenCalled();
    expect(speedInsightsMounts).toHaveBeenCalled();
  });

  it('mounts neither while the page is prerendered, so no pageview is counted', async () => {
    setPrerendering(true);
    await mountShellBody();
    expect(analyticsMounts).not.toHaveBeenCalled();
    expect(speedInsightsMounts).not.toHaveBeenCalled();
  });

  it('mounts both on activation', async () => {
    setPrerendering(true);
    await mountShellBody();
    activate();
    expect(analyticsMounts).toHaveBeenCalled();
    expect(speedInsightsMounts).toHaveBeenCalled();
  });
});
