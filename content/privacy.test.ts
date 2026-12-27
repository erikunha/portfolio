import { describe, expect, it } from 'vitest';
import sitemap from '@/app/sitemap';
import { ASK_KV_TTL_S } from '@/features/ask/server/interaction-log';
import { CONTACT_MESSAGE_TTL_SECONDS } from '@/features/contact/server/outbox';
import { VITALS_TTL_S } from '@/features/measured/server/store';
import { CSP_COUNTER_TTL_S } from '@/lib/errors/csp-violation';
import { ERR_KV_TTL_S } from '@/lib/errors/error-report-retention';
import { contactCopy } from './contact-copy';
import { footerContent } from './footer';
import { privacyContent } from './privacy';
import { shellUi } from './shell-ui';
import {
  headerLanguageSwitchPaths,
  SITE_LOCALE,
  SITE_LOCALES,
  type SiteLocale,
} from './site-locale';
import { social } from './social';

const SECONDS_PER_DAY = 86_400;
const DAYS_IN_A_WEEK_LIST = 7;
const DAY_WORD: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'days',
  [SITE_LOCALE.pt]: 'dias',
};

const UPPER_BOUND: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'up to',
  [SITE_LOCALE.pt]: 'até',
};

const days = (seconds: number) => seconds / SECONDS_PER_DAY;

const periodsIn = (locale: SiteLocale, text: string) =>
  [...text.matchAll(new RegExp(`(\\d+) ${DAY_WORD[locale]}`, 'g'))].map((match) =>
    Number(match[1]),
  );

const ADDRESS_CODE_PERIODS = {
  [SITE_LOCALE.en]: { counter: 'for up to 24 hours', repeat: 'For up to 60 seconds' },
  [SITE_LOCALE.pt]: { counter: 'por até 24 horas', repeat: 'Por até 60 segundos' },
};

function pagePeriods(locale: SiteLocale): Record<string, number[]> {
  const content = privacyContent[locale];
  const blocks = [
    { id: 'intro', text: content.intro },
    ...content.sections.map((section) => ({
      id: section.id,
      text: section.body.map((part) => (typeof part === 'string' ? part : '')).join(''),
    })),
  ];
  return Object.fromEntries(
    blocks
      .map(({ id, text }) => [id, periodsIn(locale, text)] as const)
      .filter(([, periods]) => periods.length > 0),
  );
}

describe.each(SITE_LOCALES)('retention periods stated to a visitor (%s)', (locale) => {
  it('states on the page the periods the code applies, and no other period', () => {
    expect(pagePeriods(locale)).toEqual({
      contact: [days(CONTACT_MESSAGE_TTL_SECONDS)],
      assistant: [days(ASK_KV_TTL_S)],
      errors: [days(ERR_KV_TTL_S), days(CSP_COUNTER_TTL_S)],
      speed: [days(VITALS_TTL_S) + DAYS_IN_A_WEEK_LIST],
    });
  });

  it('states the contact period on the page as an upper bound', () => {
    const contact = privacyContent[locale].sections.find((section) => section.id === 'contact');

    expect(contact?.body.join('')).toContain(
      `${UPPER_BOUND[locale]} ${days(CONTACT_MESSAGE_TTL_SECONDS)} ${DAY_WORD[locale]}`,
    );
  });

  it('states in the contact notice the period of a stored message', () => {
    expect(periodsIn(locale, contactCopy[locale].form.privacy.text)).toEqual([
      days(CONTACT_MESSAGE_TTL_SECONDS),
    ]);
  });

  it('states in the assistant notice the period of a stored question', () => {
    expect(periodsIn(locale, shellUi[locale].privacy)).toEqual([days(ASK_KV_TTL_S)]);
  });
});

describe('the approved short notices', () => {
  it('words the contact notice as approved', () => {
    const sentence = (locale: SiteLocale) => {
      const { text, linkLabel, end } = contactCopy[locale].form.privacy;
      return `${text}${linkLabel}${end}`;
    };
    expect(sentence(SITE_LOCALE.en)).toBe(
      'Your message is stored for up to 90 days (Upstash) and reaches my email through Resend, where it stays without a limit. Your IP becomes a code and is not saved with it. Details in Privacy.',
    );
    expect(contactCopy[SITE_LOCALE.pt].form.privacy.href).toBe('/pt/privacy');
    expect(sentence(SITE_LOCALE.pt)).toBe(
      'Sua mensagem fica salva por até 90 dias (Upstash) e chega ao meu email pela Resend, onde fica sem prazo. Seu IP vira um código e não é salvo com ela. Detalhes em Privacidade.',
    );
  });

  it('opens the assistant notice with the approved sentences', () => {
    expect(shellUi[SITE_LOCALE.en].privacy).toMatch(
      /^Question and answer are stored for 90 days\. The question, with the earlier ones of this conversation, goes to Anthropic's model\. /,
    );
    expect(shellUi[SITE_LOCALE.pt].privacy).toMatch(
      /^Pergunta e resposta ficam 90 dias\. A pergunta, com as anteriores desta conversa, vai para o modelo da Anthropic\. /,
    );
  });
});

describe('how a visitor reaches the privacy page', () => {
  it.each([
    [SITE_LOCALE.en, 'PRIVACY', '/privacy'],
    [SITE_LOCALE.pt, 'PRIVACIDADE', '/pt/privacy'],
  ] as const)('links it from the %s footer', (locale, label, href) => {
    const links = footerContent[locale].groups.flatMap((group) => group.links);
    expect(links).toContainEqual({ label, href });
  });

  it('lists both addresses in the sitemap as alternates of each other', () => {
    const entries = sitemap();
    const languages = {
      'pt-BR': `${social.site}/pt/privacy`,
      'en-US': `${social.site}/privacy`,
      'x-default': `${social.site}/privacy`,
    };
    for (const url of [`${social.site}/privacy`, `${social.site}/pt/privacy`]) {
      expect(entries.find((entry) => entry.url === url)?.alternates?.languages, url).toEqual(
        languages,
      );
    }
  });

  it.each(['/privacy', '/pt/privacy'])('pairs the two languages in the header of %s', (path) => {
    expect(headerLanguageSwitchPaths(path)).toEqual({ en: '/privacy', pt: '/pt/privacy' });
  });
});

describe.each(SITE_LOCALES)('the address code a visitor is told about (%s)', (locale) => {
  it('says how long the abuse counters and the repeat check keep it', () => {
    const address = privacyContent[locale].sections.find((section) => section.id === 'ip');
    const stated = address?.body.join('');

    expect(stated).toContain(ADDRESS_CODE_PERIODS[locale].counter);
    expect(stated).toContain(ADDRESS_CODE_PERIODS[locale].repeat);
  });
});

const STATED: Record<
  SiteLocale,
  Record<'assistant' | 'errors' | 'speed' | 'ip' | 'browser' | 'deletion', string[]>
> = {
  [SITE_LOCALE.en]: {
    assistant: ['passwords, tokens, keys, emails', 'and then shortens long text'],
    errors: [
      'blocks something on a page',
      'the rule, the blocked host and the page path',
      'what your browser says about itself (name, version, system and device)',
      'with the error message may reach my email, and stays there until I delete it',
    ],
    speed: [
      'the site version',
      'how the page was opened',
      'a click, a tap or a key',
      'also counts visits: the page, where you came from, your rough location, device, system and browser',
    ],
    ip: [
      'with a mark of the question and the number of the request',
      'the server log records the code',
    ],
    deletion: [
      'deletes the contact messages among them',
      'cancels one that still waits to be sent',
      'A copy already in my inbox stays',
      'The numbers last until you close the tab. After that, write to me and say what you asked and when.',
    ],
    browser: ['whether you followed the channel link'],
  },
  [SITE_LOCALE.pt]: {
    assistant: ['senhas, tokens, chaves, emails', 'e depois corta textos longos'],
    errors: [
      'bloqueia algo numa página',
      'a regra, o domínio bloqueado e o caminho da página',
      'o que o navegador diz sobre si (nome, versão, sistema e aparelho)',
      'com a mensagem de erro pode chegar ao meu email e fica lá até eu apagar',
    ],
    speed: [
      'a versão do site',
      'como a página foi aberta',
      'um clique, um toque ou uma tecla',
      'também conta visitas: a página, de onde você veio, a região aproximada, o aparelho, o sistema e o navegador',
    ],
    ip: ['com uma marca da pergunta e o número do pedido', 'o registro do servidor anota o código'],
    deletion: [
      'Apaga também as mensagens de contato entre eles',
      'cancela a que ainda espera envio',
      'A cópia que já chegou ao meu email continua lá',
      'Os números duram até você fechar a aba. Depois disso, escreva para mim e diga o que perguntou e quando.',
    ],
    browser: ['e se você abriu o link do canal'],
  },
};

describe.each(SITE_LOCALES)('what the code does with a visitor record (%s)', (locale) => {
  it.each(Object.entries(STATED[locale]))('is stated in the %s section', (id, claims) => {
    const section = privacyContent[locale].sections.find((candidate) => candidate.id === id);
    const stated = section?.body.map((part) => (typeof part === 'string' ? part : '')).join('');

    for (const claim of claims) expect(stated).toContain(claim);
  });
});
