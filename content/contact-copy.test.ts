import { describe, expect, it } from 'vitest';
import { ContactContentSchema } from './contact';
import { contactCopy } from './contact-copy';
import { contactHoursPhrase, fillCopy } from './contact-phrases';
import { SITE_LOCALE } from './site-locale';

const EM_DASH = '\u2014';
const EN_DASH = '\u2013';

const collectStrings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(collectStrings);
  if (value !== null && typeof value === 'object') {
    return Object.values(value).flatMap(collectStrings);
  }
  return [];
};

describe('fillCopy', () => {
  it('fills named placeholders with strings and numbers', () => {
    expect(fillCopy('back in ~{hours}h, {note}', { hours: 3, note: 'ok' })).toBe('back in ~3h, ok');
  });

  it('fills a placeholder used twice', () => {
    expect(fillCopy('{a} and {a}', { a: 'x' })).toBe('x and x');
  });

  it('leaves a placeholder without a value visible instead of printing undefined', () => {
    expect(fillCopy('{known} {missing}', { known: 'a' })).toBe('a {missing}');
  });
});

describe('contactHoursPhrase', () => {
  it.each([
    [9, '9 hours'],
    [1, '1 hour'],
    [0.5, '0.5 hours'],
    [0.25, '0.25 hours'],
    [0, '0 hours'],
  ])('phrases %s as %s', (hours, expected) => {
    expect(contactHoursPhrase(contactCopy[SITE_LOCALE.en].timezone.hours, hours)).toBe(expected);
  });
});

describe('timezone panel copy', () => {
  const { timezone } = contactCopy[SITE_LOCALE.en];

  it('passes the contact schema', () => {
    expect(ContactContentSchema.safeParse(contactCopy[SITE_LOCALE.en]).success).toBe(true);
  });

  it('states the facts the spec lists', () => {
    expect(timezone.facts.modeValue).toBe(
      'open to any arrangement: remote worldwide, hybrid or on-site',
    );
    expect(timezone.facts.engagementValue).toBe('full-time, contract, part-time or paid trial');
    expect(timezone.facts.replyValue).toBe('within 2 working days');
    expect(timezone.propose.label).toContain('PROPOSE_IN_MESSAGE');
  });

  it('keeps the reply window in one place', () => {
    expect(Object.keys(contactCopy[SITE_LOCALE.en].channels)).not.toContain('replyValue');
    expect(timezone.overlap.none).toContain(timezone.facts.replyValue);
  });

  it('reads ONLINE NOW and OFF HOURS as the spec words them', () => {
    expect(timezone.status.online).toBe('ONLINE NOW ·\u00a0likely to reply today');
    expect(fillCopy(timezone.status.offHours, { hours: 4 })).toBe(
      'OFF HOURS ·\u00a0back in ~4h, message anyway',
    );
  });

  it('composes the footer overlap line', () => {
    const line = [
      fillCopy(timezone.overlap.summary, {
        hours: contactHoursPhrase(contactCopy[SITE_LOCALE.en].timezone.hours, 9),
      }),
      fillCopy(timezone.overlap.range, { start: '09:00', end: '18:00' }),
    ].join(timezone.overlap.separator);

    expect(line).toBe('9 hours overlap ·\u00a009:00 to 18:00 your time');
  });

  it('confirms a proposed slot was added to the message', () => {
    expect(timezone.propose.added).toBe('added to your message');
  });

  it('names the link back to the message field', () => {
    expect(timezone.propose.focusLink).toContain('message');
  });

  it('gives the panel its own heading, apart from the channels heading', () => {
    expect(timezone.title.length).toBeGreaterThan(0);
    expect(timezone.title).not.toBe(contactCopy[SITE_LOCALE.en].channels.title);
    expect(timezone.marker.length).toBeGreaterThan(0);
  });

  it('drops the timezone fact the clocks already state', () => {
    expect(Object.keys(contactCopy[SITE_LOCALE.en].channels)).not.toContain('timezoneLabel');
  });

  it('has a 00/06/12/18/24 axis', () => {
    expect(timezone.axis).toEqual(['00', '06', '12', '18', '24']);
  });

  it('uses no em or en dash anywhere a person reads', () => {
    for (const text of collectStrings(timezone)) {
      expect(text, `"${text}" must not contain an em or en dash (lessons rule 14)`).not.toContain(
        EM_DASH,
      );
      expect(text, `"${text}" must not contain an en dash (lessons rule 14)`).not.toContain(
        EN_DASH,
      );
    }
  });
});

describe('email placeholder', () => {
  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'shows the same example address as the %s errors',
    (locale) => {
      const { form, errors } = contactCopy[locale];

      expect(form.emailPlaceholder).toBe(errors.email.example);
    },
  );
});

describe('timezone panel middle dots', () => {
  const texts = (value: unknown): string[] => {
    if (typeof value === 'string') return [value];
    return value && typeof value === 'object' ? Object.values(value).flatMap(texts) : [];
  };

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])('stay with the words after them in %s', (locale) => {
    const dotted = texts(contactCopy[locale].timezone).filter((text) => text.includes('·'));

    expect(dotted.length).toBeGreaterThan(0);
    expect(dotted.filter((text) => /·(?!\u00a0)/.test(text))).toEqual([]);
  });
});
