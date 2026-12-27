import { getByRole, getByText, queryAllByText, queryByText } from '@testing-library/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { dawMixer, dawMixerCopy } from '@/content/daw-mixer';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';

async function renderDesktop(locale: SiteLocale = SITE_LOCALE.en): Promise<HTMLElement> {
  const { DawMixerDesktop } = await import('./DawMixerDesktop');
  const html = renderToStaticMarkup(
    createElement(DawMixerDesktop, { mixer: dawMixer[locale], copy: dawMixerCopy[locale] }),
  );
  const container = document.createElement('div');
  container.innerHTML = html;
  return container;
}

async function renderMobile(locale: SiteLocale = SITE_LOCALE.en): Promise<HTMLElement> {
  const { DawMixerMobile } = await import('./DawMixerContent');
  const html = renderToStaticMarkup(
    createElement(DawMixerMobile, { mixer: dawMixer[locale], copy: dawMixerCopy[locale] }),
  );
  const container = document.createElement('div');
  container.innerHTML = html;
  return container;
}

describe('DawMixerContent: desktop', () => {
  it('renders 3 channel rows', async () => {
    const doc = await renderDesktop();
    expect(doc.querySelectorAll('[data-testid^="channel-"]').length).toBe(3);
  });

  it('renders CH 01, CH 02 and MASTER', async () => {
    const doc = await renderDesktop();
    for (const id of ['CH 01', 'CH 02', 'MASTER']) {
      expect(getByText(doc, id)).not.toBeNull();
      expect(doc.querySelector(`[data-testid="channel-${id}"]`)).not.toBeNull();
    }
    for (const id of ['CH 03', 'CH 04', 'CH 05']) {
      expect(queryByText(doc, id)).toBeNull();
      expect(doc.querySelector(`[data-testid="channel-${id}"]`)).toBeNull();
    }
  });

  it('gives only the session name and state on the session line', async () => {
    const doc = await renderDesktop();
    expect(doc.querySelector('[data-testid="session-header"] > span')?.textContent).toBe(
      'YELLOW_TAKE_03.ALS · MIXING',
    );
  });

  it('renders the session header with session name', async () => {
    const doc = await renderDesktop();
    const header = doc.querySelector('[data-testid="session-header"]');
    expect(header?.textContent).toContain('YELLOW_TAKE_03.ALS');
  });

  it('CH 02 has focused class (active channel indicator)', async () => {
    const doc = await renderDesktop();
    const ch02 = doc.querySelector('[data-testid="channel-CH 02"]');
    expect(ch02?.hasAttribute('data-focused')).toBe(true);
  });

  it('MASTER channel row has data-channel="master"', async () => {
    const doc = await renderDesktop();
    const masterRow = doc.querySelector('[data-testid="channel-MASTER"]');
    expect(masterRow?.getAttribute('data-channel')).toBe('master');
  });

  it('MASTER row shows LUFS data', async () => {
    const doc = await renderDesktop();
    const master = doc.querySelector('[data-testid="channel-MASTER"]');
    expect(master?.textContent).toContain('-14');
  });

  it('each channel renders a VuMeter with correct initial level', async () => {
    const doc = await renderDesktop();
    const vu = getByRole(doc, 'slider', {
      name: `RHYTHM ${dawMixerCopy[SITE_LOCALE.en].controls.vuMeter}`,
    });
    expect(vu.getAttribute('aria-valuenow')).toBe('71');
  });
});

describe('DawMixerContent: mobile', () => {
  it('renders 3 channel cards', async () => {
    const doc = await renderMobile();
    expect(doc.querySelectorAll('[data-testid^="channel-mobile-"]').length).toBe(3);
  });

  it('gives only the session name and state on the phone session line', async () => {
    const doc = await renderMobile();
    expect(doc.querySelector('[data-testid="session-header-mobile"] > div')?.textContent).toBe(
      'YELLOW_TAKE_03.ALS · MIXING',
    );
  });

  it('renders mobile session header', async () => {
    const doc = await renderMobile();
    expect(doc.querySelector('[data-testid="session-header-mobile"]')).not.toBeNull();
  });

  it('renders CH 01, CH 02 and MASTER with its terminal lines', async () => {
    const doc = await renderMobile();
    expect(getByText(doc, 'CH 01')).not.toBeNull();
    expect(doc.querySelector('[data-testid="channel-mobile-CH 01"]')).not.toBeNull();
    expect(getByText(doc, 'CH 02')).not.toBeNull();
    expect(doc.querySelector('[data-testid="channel-mobile-CH 02"]')).not.toBeNull();
    const master = doc.querySelector('[data-testid="channel-mobile-MASTER"]');
    expect(master?.getAttribute('data-channel')).toBe('master');
    expect(master?.textContent).toContain('fewer plugins, more space');
  });

  it('bold text from **markers** renders as <strong> in channel desc', async () => {
    const doc = await renderMobile();
    const ch02 = doc.querySelector('[data-testid="channel-mobile-CH 02"]');
    expect(ch02).not.toBeNull();
    const strong = getByText(ch02 as HTMLElement, 'the voice', {
      selector: '[data-testid="mx-ref"] strong',
    });
    expect(strong).not.toBeNull();
    expect(strong?.textContent).toContain('the voice');
  });
});

describe('DawMixerContent: copy per locale', () => {
  it('speaks Portuguese in the desktop session header and column labels', async () => {
    const doc = await renderDesktop(SITE_LOCALE.pt);
    const header = doc.querySelector('[data-testid="session-header"]')?.textContent ?? '';
    expect(header).toContain('YELLOW_TAKE_03.ALS · MIXAGEM');
    const labels = doc.querySelector('.daw-mixer-labels')?.textContent ?? '';
    expect(labels).toContain('CADEIA DE PLUGINS');
    expect(labels).not.toContain('PLUGIN CHAIN');
  });

  it('speaks Portuguese in the mobile header, signal flow title and lead legend', async () => {
    const doc = await renderMobile(SITE_LOCALE.pt);
    const header = doc.querySelector('[data-testid="session-header-mobile"]')?.textContent ?? '';
    expect(header).toContain('YELLOW_TAKE_03.ALS · MIXAGEM');
    const whole = doc.querySelector('[data-testid="daw-mixer-mobile"]')?.textContent ?? '';
    expect(whole).toContain('// fluxo do sinal');
    expect(whole).toContain('CH 02 = principal');
    expect(whole).not.toContain('signal flow');
  });

  it('keeps English labels on the English locale', async () => {
    const doc = await renderMobile(SITE_LOCALE.en);
    const whole = doc.querySelector('[data-testid="daw-mixer-mobile"]')?.textContent ?? '';
    expect(whole).toContain('// signal flow');
    expect(whole).toContain('CH 02 = lead');
  });
});

describe('DawMixerContent: XSS safety (behavioral)', () => {
  it('ParsedText renders bold markers as <strong>, not raw HTML', async () => {
    const doc = await renderDesktop();
    const ch02 = doc.querySelector('[data-testid="channel-CH 02"]');
    expect(ch02).not.toBeNull();
    const strong = getByText(ch02 as HTMLElement, 'the voice', { selector: 'strong' });
    expect(strong).not.toBeNull();
    expect(strong?.textContent).toBe('the voice');
    expect(ch02?.textContent).not.toContain('**');
  });

  it('ParsedText renders plain text without extra wrappers', async () => {
    const doc = await renderDesktop();
    const ch01 = doc.querySelector('[data-testid="channel-CH 01"]');
    expect(ch01?.querySelector('strong')).toBeNull();
    expect(ch01?.textContent).toContain('Gretsch');
  });
});

describe('DawMixerContent variant selection', () => {
  it('ships the phone and the desktop mixer in one static document, in the requested locale', async () => {
    const { DawMixerContent } = await import('./DawMixerContent');
    for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt]) {
      const html = renderToStaticMarkup(createElement(DawMixerContent, { locale }));
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const phone = doc.querySelectorAll('[data-testid="daw-mixer-mobile"]');
      const desktop = doc.querySelectorAll('[data-testid="daw-mixer-desktop"]');
      expect(phone).toHaveLength(1);
      expect(desktop).toHaveLength(1);
      expect(phone[0]?.closest('[data-mixer-variant]')?.getAttribute('data-mixer-variant')).toBe(
        'touch',
      );
      expect(desktop[0]?.closest('[data-mixer-variant]')?.getAttribute('data-mixer-variant')).toBe(
        'pointer',
      );
      expect(doc.querySelectorAll('[data-testid^="channel-mobile-"]')).toHaveLength(3);
      expect(doc.body.textContent).toContain(dawMixer[locale].channels[0]?.desc.split(' · ')[0]);
    }
  });

  it('gives no id to two elements, so both variants can share one page', async () => {
    const { DawMixerContent } = await import('./DawMixerContent');
    const html = renderToStaticMarkup(createElement(DawMixerContent, { locale: SITE_LOCALE.en }));
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const ids = Array.from(doc.querySelectorAll('[id]'), (element) => element.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

const TRACKS = [
  { locale: SITE_LOCALE.en, names: ['RHYTHM', 'LEAD', '2-BUSS'] },
  { locale: SITE_LOCALE.pt, names: ['BASE', 'SOLO', '2-BUSS'] },
];
const DESCRIPTIONS = {
  [SITE_LOCALE.en]: [
    'Gretsch · clean strums',
    'lead with drive · the voice',
    '2 tracks · mastering',
  ],
  [SITE_LOCALE.pt]: [
    'Gretsch · palhetada limpa',
    'solo com drive · a voz',
    '2 faixas · masterização',
  ],
};
const SHORT_PLUGINS = ['DRIVE', 'DELAY', 'SSL', 'TAPE', 'LIMIT'];
const VIEWS = [
  {
    view: 'desktop',
    render: renderDesktop,
    plugins: '.plugin-chip',
    descriptions: '[data-testid="mixer-desc"]',
  },
  {
    view: 'phone',
    render: renderMobile,
    plugins: '[data-testid^="plugin-mobile-"]',
    descriptions: '[data-testid="mx-ref"]',
  },
];

describe('DawMixerContent: the words a visitor reads', () => {
  for (const { view, render, plugins } of VIEWS) {
    for (const { locale, names } of TRACKS) {
      it(`${view} ${locale}: names the three tracks and the short plugins`, async () => {
        const doc = await render(locale);
        for (const name of names) {
          expect(queryAllByText(doc, name, { exact: true }).length).toBeGreaterThan(0);
        }
        const rows = [...doc.querySelectorAll<HTMLElement>(plugins)];
        for (const plugin of SHORT_PLUGINS) {
          expect(
            rows.some((row) => queryByText(row, plugin, { exact: true }) !== null),
            plugin,
          ).toBe(true);
        }
      });
    }
  }

  for (const { view, render, descriptions } of VIEWS) {
    for (const { locale } of TRACKS) {
      it(`${view} ${locale}: describes each track in the short words`, async () => {
        const doc = await render(locale);
        const read = [...doc.querySelectorAll(descriptions)].map((node) => node.textContent);
        expect(read).toEqual(DESCRIPTIONS[locale]);
      });
    }
  }

  it('tells the Portuguese lead track apart from its solo and mute buttons', async () => {
    const doc = await renderDesktop(SITE_LOCALE.pt);
    for (const name of ['SOLO isolar (S)', 'SOLO silenciar (M)', 'BASE isolar (S)']) {
      expect(getByRole(doc, 'button', { name })).not.toBeNull();
    }
  });
});
