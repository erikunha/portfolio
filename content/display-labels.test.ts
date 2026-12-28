import { describe, expect, it } from 'vitest';
import { pctToDb } from '@/features/home/mixer/ui/DawMixer/FaderIsland/pct-to-db';
import { buildEqSpectrum } from '@/lib/format/eq-spectrum';
import { aiStack, companyLabel, receiptMetricLabel } from './display-labels';
import { guitarPresentation } from './guitar-rig';
import { projectReceipts } from './perf-receipts';
import { CONFIDENTIAL_COMPANY } from './schemas';
import { ogImage } from './seo';
import { SITE_HTML_LANG, SITE_LOCALE } from './site-locale';

const pt = SITE_LOCALE.pt;
const en = SITE_LOCALE.en;

describe('words shown on a Portuguese page', () => {
  it('names every receipt metric in Portuguese, except the one that is an acronym', () => {
    const untranslated = projectReceipts(pt)
      .map((receipt) => receipt.metric)
      .filter((metric) => receiptMetricLabel(pt, metric) === metric);
    expect(untranslated.filter((metric) => metric !== 'LCP')).toEqual([]);
  });

  it('says confidential in the language of the page, in both casings', () => {
    expect(companyLabel(pt, CONFIDENTIAL_COMPANY)).toBe('Confidencial');
    expect(companyLabel(pt, `@ ${CONFIDENTIAL_COMPANY.toUpperCase()}`)).toBe('@ CONFIDENCIAL');
    expect(companyLabel(en, CONFIDENTIAL_COMPANY)).toBe(CONFIDENTIAL_COMPANY);
  });

  it('uses the resume words for the AI line', () => {
    expect(aiStack[pt].slice(0, 3)).toEqual(['Sistemas de LLM', 'Evals', 'Agentes']);
  });

  it('writes decimals with a comma on the fader and the equalizer', () => {
    expect(pctToDb(50, SITE_HTML_LANG[pt])).toBe('-3,5');
    expect(pctToDb(50)).toBe('-3.5');
    const spoken = buildEqSpectrum(guitarPresentation[pt].eqSpectrum, SITE_HTML_LANG[pt]).ariaLabel;
    expect(spoken).toMatch(/\d,\d kHz/);
    expect(spoken).not.toMatch(/\d\.\d/);
  });

  it('gives each language its own social image', () => {
    expect(ogImage('alt', pt).url).toBe('/og-pt.png');
    expect(ogImage('alt', en).url).toBe('/og.png');
  });
});
