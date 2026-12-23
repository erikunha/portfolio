import { getByRole } from '@testing-library/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { dawMixer, dawMixerCopy } from '@/content/daw-mixer';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { DawMixerDesktop } from './DawMixerDesktop';

function render(locale: SiteLocale): HTMLElement {
  const html = renderToStaticMarkup(
    createElement(DawMixerDesktop, { mixer: dawMixer[locale], copy: dawMixerCopy[locale] }),
  );
  const container = document.createElement('div');
  container.innerHTML = html;
  return container;
}

const accessibleNames = (doc: HTMLElement) =>
  Array.from(doc.querySelectorAll('[aria-label]'), (el) => el.getAttribute('aria-label') ?? '');

const valueTexts = (doc: HTMLElement) =>
  Array.from(doc.querySelectorAll('[aria-valuetext]'), (el) => el.getAttribute('aria-valuetext'));

describe.each(Object.values(SITE_LOCALE))('desktop mixer accessible names (%s)', (locale) => {
  const { controls } = dawMixerCopy[locale];

  it('names every meter, fader and toggle from the locale copy', () => {
    const doc = render(locale);
    const names = accessibleNames(doc);
    for (const ch of dawMixer[locale].channels) {
      expect(names, `${ch.name} meter`).toContain(`${ch.name} ${controls.vuMeter}`);
      expect(getByRole(doc, 'slider', { name: `${ch.name} ${controls.vuMeter}` })).not.toBeNull();
      expect(names, `${ch.name} fader`).toContain(`${ch.name} ${controls.fader}`);
      expect(getByRole(doc, 'slider', { name: `${ch.name} ${controls.fader}` })).not.toBeNull();
      for (const button of ch.buttons) {
        const spoken = (controls.buttons as Record<string, string>)[button] ?? button;
        expect(names, `${ch.name} ${button}`).toContain(`${ch.name} ${spoken}`);
        expect(getByRole(doc, 'button', { name: `${ch.name} ${spoken}` })).not.toBeNull();
      }
    }
  });

  it('states knob angles with the locale degree word', () => {
    const texts = valueTexts(render(locale)).filter((text) => text?.includes(controls.degrees));
    expect(texts.length, 'every knob reports its angle in degrees').toBe(
      dawMixer[locale].channels.length * 2,
    );
  });
});

describe('desktop mixer on the pt route', () => {
  it('leaves no English control name or value text', () => {
    const doc = render(SITE_LOCALE.pt);
    const english = dawMixerCopy[SITE_LOCALE.en].controls;
    const spoken = [...accessibleNames(doc), ...valueTexts(doc)].join('\n');
    for (const phrase of [english.vuMeter, english.degrees, english.buttons.R, english.buttons.M]) {
      expect(spoken, `"${phrase}" is English on the pt page`).not.toContain(phrase);
    }
  });
});
