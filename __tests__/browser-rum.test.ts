import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';

vi.mock('@vercel/analytics/next', () => ({
  Analytics: () => null,
}));
vi.mock('@vercel/speed-insights/next', () => ({
  SpeedInsights: () => null,
}));

vi.mock('next/font/local', () => ({
  default: () => ({ variable: 'mock-font', className: 'mock-font', style: {} }),
}));

vi.mock('next/script', () => ({
  default: () => null,
}));

function componentNames(node: unknown, acc: string[] = []): string[] {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const child of node) componentNames(child, acc);
    return acc;
  }
  const el = node as { type?: unknown; props?: { children?: unknown } };
  if (typeof el.type === 'function') {
    const fn = el.type as { name?: string; displayName?: string };
    acc.push(fn.displayName ?? fn.name ?? 'anonymous');
  }
  if (el.props && 'children' in el.props) componentNames(el.props.children, acc);
  return acc;
}

describe('browser RUM (Vercel Analytics + Speed Insights)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('declares @vercel/analytics and @vercel/speed-insights as runtime deps', () => {
    // behavioral-test-allow: reads package.json to assert installed deps, not source structure
    const pkg = JSON.parse(readFileSync(path.resolve(__dirname, '../package.json'), 'utf-8')) as {
      dependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.['@vercel/analytics']).toBeDefined();
    expect(pkg.dependencies?.['@vercel/speed-insights']).toBeDefined();
  });

  it('mounts Analytics + SpeedInsights when VERCEL=1', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.resetModules();
    const { RootShell } = await import('@/app/_composition/RootShell');
    const tree = RootShell({ locale: SITE_LOCALE.en, children: null });
    const names = componentNames(tree);
    expect(names).toContain('Analytics');
    expect(names).toContain('SpeedInsights');
  });

  it('omits the RUM components when VERCEL is unset', async () => {
    vi.stubEnv('VERCEL', '');
    vi.resetModules();
    const { RootShell } = await import('@/app/_composition/RootShell');
    const tree = RootShell({ locale: SITE_LOCALE.en, children: null });
    const names = componentNames(tree);
    expect(names).not.toContain('Analytics');
    expect(names).not.toContain('SpeedInsights');
  });

  it('mounts the first-party vitals reporter with or without VERCEL', async () => {
    for (const vercel of ['1', '']) {
      vi.stubEnv('VERCEL', vercel);
      vi.resetModules();
      const { RootShell } = await import('@/app/_composition/RootShell');
      expect(componentNames(RootShell({ locale: SITE_LOCALE.en, children: null }))).toContain(
        'VitalsReporter',
      );
    }
  });

  it('CSP connect-src allows the two Vercel ingest origins', async () => {
    vi.resetModules();
    const { default: config } = await import('@/next.config');
    const rules = (await config.headers?.()) ?? [];
    const csp =
      rules.flatMap((rule) => rule.headers).find(({ key }) => key === 'Content-Security-Policy')
        ?.value ?? '';
    const connectSrc = csp.split(';').find((d) => d.trim().startsWith('connect-src')) ?? '';
    expect(connectSrc).toContain('https://vitals.vercel-insights.com');
    expect(connectSrc).toContain('https://va.vercel-scripts.com');
  });
});
