import { describe, expect, it } from 'vitest';
import { gitLog } from '@/content/git-log';
import { heroContent } from '@/content/hero';
import { perfReceipts } from '@/content/perf-receipts';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';

const LOCALES = Object.values(SITE_LOCALE) as SiteLocale[];
const RECEIPT_COMPANY_PREFIX = /^@\s*/;
const COMPANY_DETAIL_SEPARATOR = ' (';
const PLACEHOLDER_COMPANIES = new Set(['confidential']);

const employerNames = (): string[] => {
  const names = new Set<string>();
  for (const locale of LOCALES) {
    for (const receipt of perfReceipts[locale]) {
      names.add(receipt.company.replace(RECEIPT_COMPANY_PREFIX, ''));
    }
    for (const entry of gitLog[locale]) {
      names.add(entry.company);
      names.add(entry.company.split(COMPANY_DETAIL_SEPARATOR)[0] ?? entry.company);
    }
  }
  return [...names]
    .map((name) => name.replaceAll('_', ' ').trim().toLowerCase())
    .filter((name) => name.length > 0 && !PLACEHOLDER_COMPANIES.has(name));
};

const normalize = (text: string) => text.replaceAll('_', ' ').toLowerCase();

describe('hero stat labels carry context without naming an employer', () => {
  it('knows the employers it guards against', () => {
    const names = employerNames();
    for (const expected of ['raylu', 'grupo sbf', 'venturus', 'betsson group']) {
      expect(names).toContain(expected);
    }
  });

  for (const locale of LOCALES) {
    it(`names no employer in the ${locale} labels`, () => {
      for (const stat of heroContent[locale].stats) {
        const label = normalize(stat.label);
        for (const name of employerNames()) {
          expect(label, `"${stat.label}" names ${name}`).not.toContain(name);
        }
      }
    });
  }

  it('derives the LCP seconds from the receipt, with the locale decimal separator', () => {
    expect(heroContent[SITE_LOCALE.en].stats[0]?.label).toBe(
      'page load (LCP) on a data-platform migration, 2.5 s to 1.3 s',
    );
    expect(heroContent[SITE_LOCALE.pt].stats[0]?.label).toBe(
      'carregamento da página (LCP) numa migração de plataforma de dados, de 2,5 s para 1,3 s',
    );
  });
});
