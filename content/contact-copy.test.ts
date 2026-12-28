import { describe, expect, it } from 'vitest';
import { ContactContentSchema } from './contact';
import { contactCopy } from './contact-copy';
import { contactHoursPhrase, fillCopy } from './contact-phrases';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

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

const OWNED_BY_ANOTHER_TEST = [
  'success.title',
  'queued.title',
  'queued.message',
  'form.submitting',
  'form.privacy.text',
  'errors.storageUnavailable',
  'errors.retryUnavailable',
  'errors.requestFailed',
];

const ADDRESSES_AND_CODES = [
  'timezone.placeLocale',
  'success.receipt.dateLocale',
  'queued.linkHref',
  'section.email',
  'section.linkedinHref',
  'form.privacy.href',
];

const WORDING: Record<string, Record<SiteLocale, string>> = {
  'success.message': { en: 'Reply within 2 working days.', pt: 'Resposta em até 2 dias úteis.' },
  'success.receipt.atLabel': { en: 'at', pt: 'em' },
  'queued.fasterLabel': { en: 'Faster:', pt: 'Mais rápido:' },
  'queued.linkLabel': { en: 'message on LinkedIn', pt: 'mensagem no LinkedIn' },
  'queued.linkGlyph': { en: '↗', pt: '↗' },
  'dismiss.label': { en: '[ ok ]', pt: '[ ok ]' },
  'dismiss.aria': {
    en: 'Dismiss this notice and write another message',
    pt: 'Dispensar o aviso e escrever outra mensagem',
  },
  'section.command': { en: 'SUDO CONTACT --INIT', pt: 'SUDO CONTACT --INIT' },
  'section.mobileCommand': { en: 'SUDO CONTACT', pt: 'SUDO CONTACT' },
  'section.copyEmail': { en: '[COPY EMAIL]', pt: '[COPIAR EMAIL]' },
  'section.copyEmailCopied': { en: '[COPIED]', pt: '[COPIADO]' },
  'section.loadingLabel': { en: 'Loading contact form', pt: 'Carregando formulário de contato' },
  'section.noscript': {
    en: 'The contact form needs JavaScript. Email me at',
    pt: 'O formulário de contato precisa de JavaScript. Envie um email para',
  },
  'channels.title': { en: 'LS -L ~/CHANNELS', pt: 'LS -L ~/CHANNELS' },
  'channels.marker': { en: '▌', pt: '▌' },
  'channels.emailLabel': { en: 'email', pt: 'email' },
  'channels.linkedinLabel': { en: 'linkedin', pt: 'linkedin' },
  'channels.linkedinCta': { en: 'MESSAGE_ON_LINKEDIN', pt: 'MENSAGEM_NO_LINKEDIN' },
  'channels.linkedinGlyph': { en: '↗', pt: '↗' },
  'channels.linkedinNewTabNote': { en: '(opens in a new tab)', pt: '(abre em uma nova guia)' },
  'channels.githubLabel': { en: 'github', pt: 'github' },
  'channels.githubAccessibleLabel': {
    en: 'github.com/erikunha (opens in a new tab)',
    pt: 'github.com/erikunha (abre em uma nova guia)',
  },
  'channels.languagesLabel': { en: 'lang', pt: 'idioma' },
  'timezone.title': { en: 'DATE --TZ ~/OVERLAP', pt: 'DATE --TZ ~/OVERLAP' },
  'timezone.marker': { en: '▌', pt: '▌' },
  'timezone.loading': {
    en: 'syncing clocks with your timezone',
    pt: 'sincronizando relógios com seu fuso horário',
  },
  'timezone.status.online': {
    en: 'ONLINE NOW ·\u00a0likely to reply today',
    pt: 'ONLINE AGORA ·\u00a0deve responder hoje',
  },
  'timezone.status.offHours': {
    en: 'OFF HOURS ·\u00a0back in ~{hours}h, message anyway',
    pt: 'FORA DO HORÁRIO ·\u00a0volta em ~{hours}h, envie mesmo assim',
  },
  'timezone.clocks.erik': { en: 'erik', pt: 'erik' },
  'timezone.clocks.you': { en: 'you', pt: 'você' },
  'timezone.clocks.link': { en: '←', pt: '←' },
  'timezone.map.erikPlace': { en: 'São Paulo', pt: 'São Paulo' },
  'timezone.map.erikLabel': { en: 'erik ·\u00a0{city}', pt: 'erik ·\u00a0{city}' },
  'timezone.map.youLabel': { en: 'you ·\u00a0{city}', pt: 'você ·\u00a0{city}' },
  'timezone.map.ariaLabel': {
    en: 'World map. Erik in {erikPlace}, you: {place}, {overlap} of shared working time.',
    pt: 'Mapa mundi. Erik em {erikPlace}, você: {place}, {overlap} de horário de trabalho compartilhado.',
  },
  'timezone.location.auto': { en: 'Your time zone: {place}', pt: 'Seu fuso: {place}' },
  'timezone.location.failed': {
    en: 'The city list did not load.',
    pt: 'A lista de cidades não carregou.',
  },
  'timezone.location.retry': { en: '[ RETRY ]', pt: '[ TENTAR DE NOVO ]' },
  'timezone.location.detectedAuto': { en: 'auto-detected', pt: 'detectado automaticamente' },
  'timezone.location.detectedManual': { en: 'set by you', pt: 'definido por você' },
  'timezone.search.label': { en: 'Cities', pt: 'Cidades' },
  'timezone.search.placeholder': { en: 'search a city', pt: 'buscar cidade' },
  'timezone.search.listLabel': { en: 'Cities', pt: 'Cidades' },
  'timezone.search.unit': { en: 'cities', pt: 'cidades' },
  'timezone.search.count': {
    en: 'Cities in the list: {matches}',
    pt: 'Cidades na lista: {matches}',
  },
  'timezone.search.countAll': { en: '{total} cities', pt: '{total} cidades' },
  'timezone.search.position': { en: '{at} of {total}', pt: '{at} de {total}' },
  'timezone.search.suggestions': { en: 'Suggestions', pt: 'Sugestões' },
  'timezone.search.results': { en: 'Results', pt: 'Resultados' },
  'timezone.search.back': { en: 'back to the detected zone', pt: 'voltar ao fuso detectado' },
  'timezone.preview.title': { en: 'Preview', pt: 'Prévia' },
  'timezone.preview.lead': { en: 'Preview: {place}', pt: 'Prévia: {place}' },
  'timezone.preview.mark': { en: 'preview', pt: 'prévia' },
  'timezone.preview.pending': { en: 'not chosen yet', pt: 'ainda não escolhida' },
  'timezone.preview.use': { en: 'use', pt: 'usar' },
  'timezone.preview.useThis': { en: 'this', pt: 'esta' },
  'timezone.preview.today': { en: 'today', pt: 'hoje' },
  'timezone.preview.tomorrow': { en: 'tomorrow', pt: 'amanhã' },
  'timezone.preview.yesterday': { en: 'yesterday', pt: 'ontem' },
  'timezone.preview.ahead': { en: '{gap} ahead of São Paulo', pt: '{gap} à frente de São Paulo' },
  'timezone.preview.behind': { en: '{gap} behind São Paulo', pt: '{gap} atrás de São Paulo' },
  'timezone.preview.same': { en: 'same time as São Paulo', pt: 'mesma hora de São Paulo' },
  'timezone.preview.shared': { en: 'in common', pt: 'em comum' },
  'timezone.search.loading': { en: 'Loading cities…', pt: 'Carregando cidades…' },
  'timezone.search.empty': {
    en: 'No city found. Try the biggest city near you.',
    pt: 'Nenhuma cidade. Tente a maior cidade perto de você.',
  },
  'timezone.erikHours': {
    en: 'erik works 10:00 to 18:00, São Paulo time',
    pt: 'erik trabalha das 10:00 às 18:00, horário de São Paulo',
  },
  'timezone.failed': { en: 'The live clock did not load.', pt: 'O relógio ao vivo não carregou.' },
  'timezone.retry': { en: '[ RETRY LIVE CLOCK ]', pt: '[ TENTAR O RELÓGIO DE NOVO ]' },
  'timezone.stale': {
    en: 'The live clock needs the page loaded again. What you typed and the answers on screen will not be kept.',
    pt: 'O relógio ao vivo precisa que a página seja carregada de novo. O que foi digitado e as respostas na tela não serão mantidos.',
  },
  'timezone.reload': { en: '[ LOAD THE PAGE AGAIN ]', pt: '[ CARREGAR A PÁGINA DE NOVO ]' },
  'timezone.panelLabel': { en: 'Time zones', pt: 'Fusos horários' },
  'timezone.loaded': { en: 'The live clock loaded.', pt: 'O relógio ao vivo carregou.' },
  'timezone.rows.erik': { en: 'erik', pt: 'erik' },
  'timezone.rows.you': { en: 'you', pt: 'você' },
  'timezone.rows.both': { en: 'both', pt: 'ambos' },
  'timezone.axis.0': { en: '00', pt: '00' },
  'timezone.axis.1': { en: '06', pt: '06' },
  'timezone.axis.2': { en: '12', pt: '12' },
  'timezone.axis.3': { en: '18', pt: '18' },
  'timezone.axis.4': { en: '24', pt: '24' },
  'timezone.slot.title': { en: 'best slot for a call', pt: 'melhor horário para uma chamada' },
  'timezone.slot.you': { en: 'you', pt: 'você' },
  'timezone.slot.erik': { en: 'erik', pt: 'erik' },
  'timezone.slot.none': {
    en: 'no live window, async only',
    pt: 'sem janela ao vivo, só assíncrono',
  },
  'timezone.slot.separator': { en: ' ·\u00a0', pt: ' ·\u00a0' },
  'timezone.propose.label': { en: 'PROPOSE_IN_MESSAGE ↙', pt: 'PROPOR_NA_MENSAGEM ↙' },
  'timezone.propose.added': { en: 'added to your message', pt: 'adicionado à sua mensagem' },
  'timezone.propose.focusLink': { en: 'edit message ↑', pt: 'editar mensagem ↑' },
  'timezone.propose.line': {
    en: 'Would a call at {you} my time ({city}), on a working day, work for you? That is {erik} for you in São Paulo.',
    pt: 'Uma chamada em dia útil às {you} no meu horário ({city}) funciona para você? Para você seriam {erik} em São Paulo.',
  },
  'timezone.propose.sameZoneLine': {
    en: 'Would a call at {you}, on a working day, work for you? We are on the same clock.',
    pt: 'Uma chamada em dia útil às {you} funciona para você? Estamos no mesmo fuso horário.',
  },
  'timezone.overlap.summary': { en: '{hours} overlap', pt: '{hours} de sobreposição' },
  'timezone.overlap.range': {
    en: '{start} to {end} your time',
    pt: '{start} às {end} seu horário',
  },
  'timezone.overlap.none': {
    en: 'async works, reply within 2 working days',
    pt: 'assíncrono funciona, resposta em até 2 dias úteis',
  },
  'timezone.overlap.separator': { en: ' ·\u00a0', pt: ' ·\u00a0' },
  'timezone.hours.one': { en: '{count} hour', pt: '{count} hora' },
  'timezone.hours.other': { en: '{count} hours', pt: '{count} horas' },
  'timezone.facts.availabilityLabel': { en: 'logistics', pt: 'logística' },
  'timezone.facts.modeLabel': { en: 'mode', pt: 'modo' },
  'timezone.facts.modeValue': {
    en: 'open to any arrangement: remote worldwide, hybrid or on-site',
    pt: 'aberto a qualquer formato: remoto global, híbrido ou presencial',
  },
  'timezone.facts.engagementLabel': { en: 'type', pt: 'tipo' },
  'timezone.facts.engagementValue': {
    en: 'full-time, contract, part-time or paid trial',
    pt: 'tempo integral, contrato, tempo parcial ou teste pago',
  },
  'timezone.facts.replyLabel': { en: 'reply', pt: 'resposta' },
  'timezone.facts.replyValue': { en: 'within 2 working days', pt: 'em até 2 dias úteis' },
  'timezone.announce': {
    en: 'Time zone set to {place}. Erik local time {erik}. Your local time {you}.',
    pt: 'Fuso definido: {place}. Horário local de Erik {erik}. Seu horário local {you}.',
  },
  'form.nameLabel': { en: '$ name:', pt: '$ nome:' },
  'form.emailLabel': { en: '$ email:', pt: '$ email:' },
  'form.messageLabel': { en: '$ message:', pt: '$ mensagem:' },
  'form.requiredNote': { en: 'All fields are required.', pt: 'Todos os campos são obrigatórios.' },
  'form.namePlaceholder': { en: 'your name', pt: 'seu nome' },
  'form.emailPlaceholder': { en: 'you@company.com', pt: 'voce@empresa.com' },
  'form.messagePlaceholder': {
    en: '[role or project, company, remote or on-site...]',
    pt: '[vaga ou projeto, empresa, remoto ou presencial...]',
  },
  'form.submit': { en: 'EXECUTE_SEND', pt: 'EXECUTAR_ENVIO' },
  'form.sending': { en: 'sending…', pt: 'enviando…' },
  'form.waiting': { en: 'waiting for manual override... _', pt: 'aguardando override manual... _' },
  'form.statusInvalid': { en: 'fix the marked fields... _', pt: 'corrija os campos marcados... _' },
  'form.statusFailed': {
    en: 'send failed, retry when ready... _',
    pt: 'envio falhou, tente de novo... _',
  },
  'form.errorPrefix': { en: 'error:', pt: 'erro:' },
  'form.errorSummary.one': { en: '! 1 field needs fixing:', pt: '! 1 campo precisa de ajuste:' },
  'form.errorSummary.many': {
    en: '! {count} fields need fixing:',
    pt: '! {count} campos precisam de ajuste:',
  },
  'form.errorSummary.separator': { en: ' · ', pt: ' · ' },
  'form.retained': { en: 'Your text is still here.', pt: 'Seu texto continua aqui.' },
  'form.retryEmail': { en: 'Retry, or email', pt: 'Tente de novo ou escreva para' },
  'form.mailtoSubject': { en: '[ref {ref}] contact', pt: '[ref {ref}] contato' },
  'form.mailtoBody': { en: 'ref: {ref}\n\n{text}', pt: 'ref: {ref}\n\n{text}' },
  'form.counterSeparator': { en: '/', pt: '/' },
  'form.privacy.linkLabel': { en: 'Privacy', pt: 'Privacidade' },
  'form.privacy.end': { en: '.', pt: '.' },
  'form.fieldLabels.name': { en: 'name', pt: 'nome' },
  'form.fieldLabels.email': { en: 'email', pt: 'email' },
  'form.fieldLabels.message': { en: 'message', pt: 'mensagem' },
  'errors.name.required': { en: 'add your name', pt: 'informe seu nome' },
  'errors.name.tooLong': {
    en: 'use at most {max} characters, you have {count}',
    pt: 'use no máximo {max} caracteres, você tem {count}',
  },
  'errors.email.empty': {
    en: 'add your email, for example {example}',
    pt: 'informe seu email, por exemplo {example}',
  },
  'errors.email.missingAt': {
    en: 'missing the @, for example {example}',
    pt: 'falta o @, por exemplo {example}',
  },
  'errors.email.missingDomain': {
    en: 'missing the domain, for example {example}',
    pt: 'falta o domínio, por exemplo {example}',
  },
  'errors.email.invalid': {
    en: 'check the format, for example {example}',
    pt: 'confira o formato, por exemplo {example}',
  },
  'errors.email.example': { en: 'you@company.com', pt: 'voce@empresa.com' },
  'errors.message.tooShort': {
    en: 'write at least {min} characters, you have {count}',
    pt: 'escreva ao menos {min} caracteres, você tem {count}',
  },
  'errors.message.tooLong': {
    en: 'use at most {max} characters, you have {count}',
    pt: 'use no máximo {max} caracteres, você tem {count}',
  },
  'errors.forbiddenOrigin': {
    en: 'this form only works on the site itself',
    pt: 'este formulário só funciona no próprio site',
  },
  'errors.rateLimited': {
    en: 'too many attempts, try again later',
    pt: 'muitas tentativas, tente de novo mais tarde',
  },
};

const leavesOf = (value: unknown, path: string[] = []): Array<[string, unknown]> =>
  value !== null && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, child]) => leavesOf(child, [...path, key]))
    : [[path.join('.'), value]];

describe('contact copy wording', () => {
  it.each(Object.values(SITE_LOCALE))('keeps every sentence a visitor reads (%s)', (locale) => {
    const skipped = new Set([...OWNED_BY_ANOTHER_TEST, ...ADDRESSES_AND_CODES]);
    const read = leavesOf(contactCopy[locale]).filter(([path]) => !skipped.has(path));
    const held = Object.entries(WORDING).map(([path, sentence]) => [path, sentence[locale]]);

    expect(Object.fromEntries(read)).toEqual(Object.fromEntries(held));
  });
});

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
