import { render, screen } from '@testing-library/react';
import { parse } from 'postcss';
import { describe, expect, it } from 'vitest';
import { readComponentsCss } from '@/__tests__/helpers/components-css';
import {
  compiledSiteStylesheet,
  declValue,
  rulesWithResolvedSelector,
  rulesWithSelector,
} from '@/__tests__/helpers/css-rules';
import { contactCopy } from '@/content/contact-copy';
import { fillCopy } from '@/content/contact-phrases';
import { SITE_LOCALE } from '@/content/site-locale';
import { ContactTimezoneStatic } from './ContactTimezoneStatic';
import './ContactTimezone.setup';

describe('ContactTimezone motion switch', () => {
  const ANIMATED = ['.ctz-pulse', '.ctz-route'];

  it('stops the pulse and the dash animation under the in-page motion switch', async () => {
    // behavioral-test-allow: motion is stylesheet-only and jsdom cannot evaluate a body attribute selector
    const stylesheet = await compiledSiteStylesheet();
    for (const selector of ANIMATED) {
      const rules = rulesWithResolvedSelector(stylesheet, `body[data-motion="reduce"] ${selector}`);
      expect(rules, `${selector} must stop animating when the motion switch is off`).toHaveLength(
        1,
      );
      expect(declValue(rules[0], 'animation')).toBe('none');
    }
  });
});

describe.each(Object.values(SITE_LOCALE))('ascii spinner on the static panel (%s)', (locale) => {
  const { timezone } = contactCopy[locale];
  const stylesheet = parse(readComponentsCss());

  function renderStatic(rows: readonly string[] = []) {
    return render(<ContactTimezoneStatic loadingLabel={timezone.loading} placeholderRows={rows} />);
  }

  it('says it is syncing clocks, in one status line, with the four glyphs hidden from readers', () => {
    const { container } = renderStatic();

    const spin = container.querySelector('[data-testid="ctz-spin"]') as HTMLElement;
    expect(spin.getAttribute('aria-hidden')).toBe('true');
    const frames = Array.from(spin.querySelectorAll('.ctz-spin-frame')).map(
      (frame) => frame.textContent,
    );
    expect(frames).toEqual(['|', '/', '-', '\\']);
    expect(spin.textContent?.startsWith('[ ')).toBe(true);
    expect(spin.textContent?.endsWith(' ]')).toBe(true);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(timezone.loading);
    expect(timezone.loading).toBe(
      locale === SITE_LOCALE.pt
        ? 'sincronizando relógios com seu fuso horário'
        : 'syncing clocks with your timezone',
    );
  });

  it('keeps Erik and the visitor as dashed placeholder rows under the line', () => {
    const rows = [
      fillCopy(timezone.map.erikLabel, { code: 'SAO' }).concat(' --:--'),
      fillCopy(timezone.map.youLabel, { code: '---' }).concat(' --:--'),
    ];
    const { container } = renderStatic(rows);

    const shown = Array.from(container.querySelectorAll('.ctz-sync-row')).map(
      (row) => row.textContent,
    );
    expect(shown).toEqual(rows);
    expect(shown[1]).toContain('---');
  });

  it('freezes on the first glyph under the motion toggle', async () => {
    // behavioral-test-allow: motion is stylesheet-only and jsdom cannot evaluate a body attribute selector
    const compiled = await compiledSiteStylesheet();
    const toggle = rulesWithResolvedSelector(
      compiled,
      'body[data-motion="reduce"] .ctz-spin-frame',
    );

    expect(declValue(toggle[0], 'animation')).toBe('none');
  });

  it('steps through the glyphs instead of fading between them', () => {
    // behavioral-test-allow: motion is stylesheet-only and jsdom cannot evaluate keyframes
    const [frame] = rulesWithSelector(stylesheet, '.ctz-spin-frame');

    expect(declValue(frame, 'animation')).toMatch(/steps\(1/);
  });
});
