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

  function renderStatic() {
    return render(<ContactTimezoneStatic copy={timezone} />);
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

  it('frames both clocks as dashes under the line, as the live panel lays them out', () => {
    renderStatic();

    expect(screen.getByText(timezone.clocks.erik)).toBeInTheDocument();
    expect(screen.getByText(timezone.clocks.you)).toBeInTheDocument();
    expect(screen.getAllByText('--:--:--')).toHaveLength(2);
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
