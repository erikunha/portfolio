import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { installMatchMedia } from '@/tests/support/match-media';
import { type MountedClient, mountClient } from './helpers/render';

vi.mock('@/content/shell-commands', () => ({
  default: [],
}));

describe('shell command hint', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    vi.resetModules();
    installMatchMedia(false);
    localStorage.setItem(MOTION_STORAGE_KEY, MOTION_CHOICE.off);
  });

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('does not list "ask <question>" as a command in the rendered shell', async () => {
    const { InteractiveShell } = await import(
      '@/features/ask/ui/InteractiveShell/InteractiveShell.client'
    );

    mounted = await mountClient(
      createElement(InteractiveShell, {
        locale: SITE_LOCALE.en,
        ui: shellUi[SITE_LOCALE.en],
        chrome: shellChrome[SITE_LOCALE.en],
      }),
    );
    const { container } = mounted;

    const hint = container.querySelector('[data-testid="shell-commands"]');
    expect(hint).not.toBeNull();
    expect(hint?.textContent ?? '').not.toContain('ask <question>');
  });
});

describe('paint cost CSS (shipped build assets)', () => {
  it('the body rule carries no text-shadow and no optimizeLegibility', () => {
    // behavioral-test-allow: reads the shipped stylesheet build asset; jsdom cannot evaluate paint cost
    const base = readFileSync(path.resolve(__dirname, '../app/css/base.css'), 'utf-8');
    const bodyBlock = base.match(/^\s*html,\s*\n\s*body\s*\{[^}]+\}/m)?.[0];
    expect(bodyBlock).toBeDefined();
    expect(bodyBlock).not.toContain('text-shadow');
    expect(bodyBlock).not.toContain('optimizeLegibility');
  });

  it('the crt-flicker animation runs at >= 3s (cheap, not jittery)', () => {
    // behavioral-test-allow: reads the shipped stylesheet build asset; jsdom cannot evaluate @keyframes timing; crt.css is authoritative after the CRT split out of the components partials
    const crt = readFileSync(
      path.resolve(__dirname, '../features/motion/ui/CRTOverlay/CRTOverlay.css'),
      'utf-8',
    );
    const flicker = crt.match(/\.crt-flicker\s*\{[^}]+\}/)?.[0] ?? '';
    const dur = flicker.match(/animation:\s*crt-flicker\s+([\d.]+)s/)?.[1];
    expect(Number(dur)).toBeGreaterThanOrEqual(3);
  });
  it('the scanline layer carries no blend mode (black multiply equals source-over and costs a backdrop copy)', () => {
    // behavioral-test-allow: reads the shipped stylesheet build asset; jsdom cannot composite blend modes
    const crt = readFileSync(
      path.resolve(__dirname, '../features/motion/ui/CRTOverlay/CRTOverlay.css'),
      'utf-8',
    );
    const scanlines = crt.match(/\.crt-scanlines\s*\{[^}]+\}/)?.[0] ?? '';
    expect(scanlines).not.toBe('');
    expect(
      scanlines,
      'scanline gradient is pure black, so any blend mode only adds a full-viewport backdrop copy per frame',
    ).not.toContain('mix-blend-mode');
  });
  it.each(['.crt-mask', '.crt-noise'])('the %s layer carries no blend mode', (selector) => {
    // behavioral-test-allow: reads the shipped stylesheet build asset; jsdom cannot composite blend modes
    const crt = readFileSync(
      path.resolve(__dirname, '../features/motion/ui/CRTOverlay/CRTOverlay.css'),
      'utf-8',
    );
    const layer =
      crt.match(new RegExp(`${selector.replace('.', '\\.')}\\s*\\{[^}]+\\}`))?.[0] ?? '';
    expect(layer).not.toBe('');
    expect(layer).toContain('opacity:');
    expect(
      layer,
      'a screen blend makes the software compositor copy the backdrop for a full-viewport layer on every frame; over the black page it equals source-over at this opacity',
    ).not.toContain('mix-blend-mode');
  });
});
