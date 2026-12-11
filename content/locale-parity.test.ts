import { describe, expect, it } from 'vitest';
import { aboutContent } from './about';
import { dawMixerCopy } from './daw-mixer';
import { gitLog } from './git-log';
import { heroContent } from './hero';
import { perfReceipts } from './perf-receipts';
import { PROFILE_FACT, profile, profilePresentation, YEARS_OF_EXPERIENCE } from './profile';
import { projects } from './projects';
import { cvDocument, summaryDocument } from './reading-views';
import { SITE_LOCALE } from './site-locale';
import { WORK_SCOPE } from './work-scope';

const PT = SITE_LOCALE.pt;
const ENGLISH_ONLY_TOKENS = /\b(YR|GROUP|COMPANY|OUTREACH|RECORDS|WEEKLY|ONE|formerly|first)\b/;
const DECIMAL_POINT = /\d\.\d/;
const DECIMAL_POINT_MAGNITUDE = /\d\.\d+\s?[MB]\b/;

describe('pt copy states the same facts in Portuguese', () => {
  it('shows the pt summary header with the pt location line, not the en one', () => {
    expect(
      summaryDocument[PT].context,
      'the /pt/summary meta line must use the pt location (Brasil, aberto a relocação, qualquer sobreposição de fuso), not the English one',
    ).toContain(profilePresentation[PT].location);
  });

  it('shows the pt CV header country in Portuguese', () => {
    expect(cvDocument[PT].location, 'the /pt/cv header says Brasil, not Brazil').toBe(
      'Paulínia, Brasil',
    );
  });

  it('keeps every pt project stat free of English-only words and decimal points', () => {
    const stats = projects[PT].flatMap((project) =>
      project.stats.map((stat) => `${stat.label} ${stat.value}`),
    );
    for (const stat of stats) {
      expect(stat, `pt project stat "${stat}" must not carry an English-only word`).not.toMatch(
        ENGLISH_ONLY_TOKENS,
      );
      expect(stat, `pt project stat "${stat}" must use the decimal comma`).not.toMatch(
        DECIMAL_POINT,
      );
    }
  });

  it('writes pt career numbers with the decimal comma', () => {
    const text = JSON.stringify(gitLog[PT]);
    expect(text, 'pt career entries must not mix 31,1M with 2.1M+').not.toMatch(
      DECIMAL_POINT_MAGNITUDE,
    );
  });

  it('translates the Encora former-name note in the pt career log', () => {
    expect(JSON.stringify(gitLog[PT])).not.toMatch(/formerly/);
  });

  it('keeps the equipment platform detail in the pt CV, as the en CV does', () => {
    const entry = cvDocument[PT].experience.find((item) => item.company === 'Confidential');
    expect(entry?.bullets.join(' '), 'the pt CV drops the service-orders detail').toContain(
      'ordens de serviço',
    );
  });

  it('does not leave English words in the pt work scope or status line', () => {
    expect(WORK_SCOPE[PT]).not.toMatch(ENGLISH_ONLY_TOKENS);
    const { statusPrefix, role, statusSuffix } = aboutContent[PT].whoami;
    const sentence = `${statusPrefix}${role}${statusSuffix}`;
    expect(sentence, 'the role word is an adjective; pt needs a noun before it').toContain(
      `nível ${role}`,
    );
  });
});

describe('the About panel answers the recruiter screen in both languages', () => {
  const EN = SITE_LOCALE.en;
  const FIRST_DETAIL = 0;

  it.each(Object.values(SITE_LOCALE))(
    'opens the %s intro with the years, the current scale and the earlier employers',
    (locale) => {
      const { intro } = aboutContent[locale].whoami;
      for (const fact of [
        String(YEARS_OF_EXPERIENCE),
        'Raylu',
        'Betsson',
        'Centauro',
        PROFILE_FACT.txPerYear,
        PROFILE_FACT.peakMau,
        '500B+',
      ]) {
        expect(intro, `the ${locale} About intro drops "${fact}"`).toContain(fact);
      }
    },
  );

  it('writes the pt intro dollar amount as US$ and keeps it in Portuguese', () => {
    const { intro } = aboutContent[PT].whoami;
    expect(intro).toContain('US$ 500B+');
    expect(intro).not.toBe(aboutContent[EN].whoami.intro);
  });

  it.each(Object.values(SITE_LOCALE))(
    'lists the %s location, timezone and availability',
    (locale) => {
      const location = `${profile.city}, ${profilePresentation[locale].location}`;
      expect(
        aboutContent[locale].whoami.details.some((line) => line.includes(location)),
        `${locale} About details lose the location line`,
      ).toBe(true);
    },
  );

  it('keeps the same number of principles and details in both locales', () => {
    expect(aboutContent[PT].whoami.principles).toHaveLength(
      aboutContent[EN].whoami.principles.length,
    );
    expect(aboutContent[PT].whoami.details).toHaveLength(aboutContent[EN].whoami.details.length);
    expect(aboutContent[PT].whoami.details[FIRST_DETAIL]).not.toBe(
      aboutContent[EN].whoami.details[FIRST_DETAIL],
    );
  });

  it('states each principle in Portuguese on /pt', () => {
    aboutContent[PT].whoami.principles.forEach((line, index) => {
      expect(line, `pt principle ${index} is the en text`).not.toBe(
        aboutContent[EN].whoami.principles[index],
      );
    });
  });

  it('names the performance receipt with the figures of its own locale', () => {
    const principles = aboutContent[PT].whoami.principles.join(' ');
    expect(principles).toContain('0,166 → 0');
    expect(principles).toContain('2.544 → 1.308ms');
    expect(aboutContent[EN].whoami.principles.join(' ')).toContain('2,544 → 1,308ms');
  });

  it('translates the hero stats group label for assistive technology', () => {
    expect(heroContent[PT].statsLabel).not.toBe(heroContent[EN].statsLabel);
  });
});

const FRAMEWORK_NAMED_LIKE_ITS_GROUP = 'ANGULAR';

describe.each(Object.values(SITE_LOCALE))('stack groups (%s)', (locale) => {
  it('never repeats a group label as one of its own chips', () => {
    for (const group of aboutContent[locale].stack.groups) {
      if (group.label === FRAMEWORK_NAMED_LIKE_ITS_GROUP) continue;
      expect(group.items, `group ${group.label} lists itself as a chip`).not.toContain(group.label);
    }
  });
});

describe('pt perf receipts', () => {
  it('writes displayed numbers with pt separators and keeps notes in Portuguese', () => {
    const lcp = perfReceipts[PT].find((receipt) => receipt.metric === 'LCP');
    expect(lcp?.displayValue, 'pt LCP receipt must use the dot thousands separator').toBe(
      '2.544 → 1.308ms',
    );
    const cls = perfReceipts[PT].find((receipt) => receipt.metric === 'CLS');
    expect(cls?.displayValue, 'pt CLS receipt must use the decimal comma').toBe('0,166 → 0');
    const sameNote = perfReceipts[PT].filter(
      (receipt, index) => receipt.note === perfReceipts[SITE_LOCALE.en][index]?.note,
    );
    expect(
      sameNote.map((receipt) => receipt.metric),
      'a pt receipt note identical to the en one was never translated',
    ).toEqual([]);
  });
});

describe('DAW mixer control names', () => {
  const SAME_IN_BOTH_LANGUAGES = new Set(['fader', 'solo']);

  it('translates each control name for pt unless the term is identical in both languages', () => {
    const en = dawMixerCopy[SITE_LOCALE.en].controls;
    const pt = dawMixerCopy[PT].controls;
    const pairs: Array<[string, string]> = [
      [en.vuMeter, pt.vuMeter],
      [en.fader, pt.fader],
      [en.degrees, pt.degrees],
      [en.buttons.R, pt.buttons.R],
      [en.buttons.M, pt.buttons.M],
      [en.buttons.S, pt.buttons.S],
    ];
    for (const [english, portuguese] of pairs) {
      if (SAME_IN_BOTH_LANGUAGES.has(english)) continue;
      expect(portuguese, `pt control name "${portuguese}" is the en text "${english}"`).not.toBe(
        english,
      );
    }
  });
});
