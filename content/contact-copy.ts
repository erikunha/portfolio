import { companyLinkCopy } from './company-link';
import type { ContactContent } from './contact-types';
import { reloadLossNotice } from './reload-loss-notice';
import { retryAction } from './retry-action';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale';
import { EMAIL_ADDRESS, LINKEDIN_URL } from './social-urls';
import { WORK_SCOPE } from './work-scope';

const REPLY_WINDOW: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'within 2 working days',
  [SITE_LOCALE.pt]: 'em até 2 dias úteis',
};
const ERIK_PLACE = 'São Paulo';

const noticesFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    success: {
      title: pt ? '✓ mensagem enviada' : '✓ message sent',
      message: pt ? `Resposta ${REPLY_WINDOW[locale]}.` : `Reply ${REPLY_WINDOW[locale]}.`,
      receipt: {
        atLabel: pt ? 'em' : 'at',
        dateLocale: pt ? 'pt-BR' : 'en-CA',
      },
    },
    queued: {
      title: pt ? '~ salvo, envio não confirmado' : '~ saved, send not confirmed',
      message: pt
        ? 'Mensagem salva. O site vai tentar enviar de novo.'
        : 'Message saved. The site will try to send it again.',
      fasterLabel: pt ? 'Mais rápido:' : 'Faster:',
      linkLabel: pt ? 'mensagem no LinkedIn' : 'message on LinkedIn',
      linkGlyph: '↗',
      linkHref: LINKEDIN_URL,
    },
    dismiss: {
      label: '[ ok ]',
      aria: pt
        ? 'Dispensar o aviso e escrever outra mensagem'
        : 'Dismiss this notice and write another message',
    },
  };
};

const contactSectionFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    section: {
      command: 'SUDO CONTACT --INIT',
      mobileCommand: 'SUDO CONTACT',
      email: EMAIL_ADDRESS,
      linkedinHref: LINKEDIN_URL,
      copyEmail: pt ? '[COPIAR EMAIL]' : '[COPY EMAIL]',
      copyEmailCopied: pt ? '[COPIADO]' : '[COPIED]',
      loadingLabel: pt ? 'Carregando formulário de contato' : 'Loading contact form',
      noscript: pt
        ? 'O formulário de contato precisa de JavaScript. Envie um email para'
        : 'The contact form needs JavaScript. Email me at',
    },
    channels: {
      title: 'LS -L ~/CHANNELS',
      marker: '▌',
      emailLabel: 'email',
      linkedinLabel: 'linkedin',
      linkedinCta: pt ? 'MENSAGEM_NO_LINKEDIN' : 'MESSAGE_ON_LINKEDIN',
      linkedinGlyph: '↗',
      linkedinNewTabNote: companyLinkCopy[locale].disclosure,
      githubLabel: 'github',
      githubAccessibleLabel: `github.com/erikunha ${companyLinkCopy[locale].disclosure}`,
      languagesLabel: pt ? 'idioma' : 'lang',
    },
  };
};

const timezoneStillFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    erikHours: pt
      ? `erik trabalha das 10:00 às 18:00, horário de ${ERIK_PLACE}`
      : `erik works 10:00 to 18:00, ${ERIK_PLACE} time`,
    failed: pt ? 'O relógio ao vivo não carregou.' : 'The live clock did not load.',
    retry: pt ? '[ TENTAR O RELÓGIO DE NOVO ]' : '[ RETRY LIVE CLOCK ]',
    stale: `${
      pt
        ? 'O relógio ao vivo precisa que a página seja carregada de novo.'
        : 'The live clock needs the page loaded again.'
    } ${reloadLossNotice[locale]}`,
    reload: pt ? '[ CARREGAR A PÁGINA DE NOVO ]' : '[ LOAD THE PAGE AGAIN ]',
    loaded: pt ? 'O relógio ao vivo carregou.' : 'The live clock loaded.',
    panelLabel: pt ? 'Fusos horários' : 'Time zones',
  };
};

const timezoneLocationFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    auto: pt ? 'Seu fuso: {place}' : 'Your time zone: {place}',
    failed: pt ? 'A lista de cidades não carregou.' : 'The city list did not load.',
    retry: retryAction[locale],
    detectedAuto: pt ? 'detectado automaticamente' : 'auto-detected',
    detectedManual: pt ? 'definido por você' : 'set by you',
  };
};

const timezoneOverviewFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    placeLocale: locale,
    title: 'DATE --TZ ~/OVERLAP',
    marker: '▌',
    loading: pt
      ? 'sincronizando relógios com seu fuso horário'
      : 'syncing clocks with your timezone',
    status: {
      online: pt
        ? 'ONLINE AGORA ·\u00a0deve responder hoje'
        : 'ONLINE NOW ·\u00a0likely to reply today',
      offHours: pt
        ? 'FORA DO HORÁRIO ·\u00a0volta em ~{hours}h, envie mesmo assim'
        : 'OFF HOURS ·\u00a0back in ~{hours}h, message anyway',
    },
    clocks: { erik: 'erik', you: pt ? 'você' : 'you', link: '←' },
    map: {
      erikPlace: ERIK_PLACE,
      erikLabel: 'erik ·\u00a0{city}',
      youLabel: pt ? 'você ·\u00a0{city}' : 'you ·\u00a0{city}',
      ariaLabel: pt
        ? 'Mapa mundi. Erik em {erikPlace}, você: {place}, {overlap} de horário de trabalho compartilhado.'
        : 'World map. Erik in {erikPlace}, you: {place}, {overlap} of shared working time.',
    },
    location: timezoneLocationFor(locale),
    search: timezoneSearchFor(locale),
    preview: timezonePreviewFor(locale),
  };
};

const timezoneSearchFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    label: pt ? 'Cidades' : 'Cities',
    placeholder: pt ? 'buscar cidade' : 'search a city',
    listLabel: pt ? 'Cidades' : 'Cities',
    unit: pt ? 'cidades' : 'cities',
    count: pt ? 'Cidades na lista: {matches}' : 'Cities in the list: {matches}',
    countAll: pt ? '{total} cidades' : '{total} cities',
    position: pt ? '{at} de {total}' : '{at} of {total}',
    suggestions: pt ? 'Sugestões' : 'Suggestions',
    results: pt ? 'Resultados' : 'Results',
    back: pt ? 'voltar ao fuso detectado' : 'back to the detected zone',
    loading: pt ? 'Carregando cidades…' : 'Loading cities…',
    empty: pt
      ? 'Nenhuma cidade. Tente a maior cidade perto de você.'
      : 'No city found. Try the biggest city near you.',
  };
};

const timezonePreviewFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    title: pt ? 'Prévia' : 'Preview',
    lead: pt ? 'Prévia: {place}' : 'Preview: {place}',
    mark: pt ? 'prévia' : 'preview',
    pending: pt ? 'ainda não escolhida' : 'not chosen yet',
    use: pt ? 'usar' : 'use',
    useThis: pt ? 'esta' : 'this',
    today: pt ? 'hoje' : 'today',
    tomorrow: pt ? 'amanhã' : 'tomorrow',
    yesterday: pt ? 'ontem' : 'yesterday',
    ahead: pt ? `{gap} à frente de ${ERIK_PLACE}` : `{gap} ahead of ${ERIK_PLACE}`,
    behind: pt ? `{gap} atrás de ${ERIK_PLACE}` : `{gap} behind ${ERIK_PLACE}`,
    same: pt ? `mesma hora de ${ERIK_PLACE}` : `same time as ${ERIK_PLACE}`,
    shared: pt ? 'em comum' : 'in common',
  };
};

const timezonePlannerFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    rows: { erik: 'erik', you: pt ? 'você' : 'you', both: pt ? 'ambos' : 'both' },
    axis: ['00', '06', '12', '18', '24'],
    slot: {
      title: pt ? 'melhor horário para uma chamada' : 'best slot for a call',
      you: pt ? 'você' : 'you',
      erik: 'erik',
      none: pt ? 'sem janela ao vivo, só assíncrono' : 'no live window, async only',
      separator: ' ·\u00a0',
    },
    propose: {
      label: pt ? 'PROPOR_NA_MENSAGEM ↙' : 'PROPOSE_IN_MESSAGE ↙',
      added: pt ? 'adicionado à sua mensagem' : 'added to your message',
      focusLink: pt ? 'editar mensagem ↑' : 'edit message ↑',
      line: pt
        ? `Uma chamada em dia útil às {you} no meu horário ({city}) funciona para você? Para você seriam {erik} em ${ERIK_PLACE}.`
        : `Would a call at {you} my time ({city}), on a working day, work for you? That is {erik} for you in ${ERIK_PLACE}.`,
      sameZoneLine: pt
        ? 'Uma chamada em dia útil às {you} funciona para você? Estamos no mesmo fuso horário.'
        : 'Would a call at {you}, on a working day, work for you? We are on the same clock.',
    },
  };
};

const timezoneSummaryFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    overlap: {
      summary: pt ? '{hours} de sobreposição' : '{hours} overlap',
      range: pt ? '{start} às {end} seu horário' : '{start} to {end} your time',
      none: pt
        ? `assíncrono funciona, resposta ${REPLY_WINDOW.pt}`
        : `async works, reply ${REPLY_WINDOW.en}`,
      separator: ' ·\u00a0',
    },
    hours: {
      one: pt ? '{count} hora' : '{count} hour',
      other: pt ? '{count} horas' : '{count} hours',
    },
    facts: {
      availabilityLabel: pt ? 'logística' : 'logistics',
      modeLabel: pt ? 'modo' : 'mode',
      modeValue: WORK_SCOPE[locale],
      engagementLabel: pt ? 'tipo' : 'type',
      engagementValue: pt
        ? 'tempo integral, contrato, tempo parcial ou teste pago'
        : 'full-time, contract, part-time or paid trial',
      replyLabel: pt ? 'resposta' : 'reply',
      replyValue: REPLY_WINDOW[locale],
    },
    announce: pt
      ? 'Fuso definido: {place}. Horário local de Erik {erik}. Seu horário local {you}.'
      : 'Time zone set to {place}. Erik local time {erik}. Your local time {you}.',
  };
};

const contactFieldsFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    nameLabel: pt ? '$ nome:' : '$ name:',
    emailLabel: '$ email:',
    messageLabel: pt ? '$ mensagem:' : '$ message:',
    requiredNote: pt ? 'Todos os campos são obrigatórios.' : 'All fields are required.',
    namePlaceholder: pt ? 'seu nome' : 'your name',
    emailPlaceholder: pt ? 'voce@empresa.com' : 'you@company.com',
    messagePlaceholder: pt
      ? '[vaga ou projeto, empresa, remoto ou presencial...]'
      : '[role or project, company, remote or on-site...]',
  };
};

const contactSubmissionFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    submit: pt ? 'EXECUTAR_ENVIO' : 'EXECUTE_SEND',
    submitting: pt ? 'ENVIANDO...' : 'SENDING...',
    sending: pt ? 'enviando…' : 'sending…',
    waiting: pt ? 'aguardando override manual... _' : 'waiting for manual override... _',
    statusInvalid: pt ? 'corrija os campos marcados... _' : 'fix the marked fields... _',
    statusFailed: pt ? 'envio falhou, tente de novo... _' : 'send failed, retry when ready... _',
    errorPrefix: pt ? 'erro:' : 'error:',
    errorSummary: {
      one: pt ? '! 1 campo precisa de ajuste:' : '! 1 field needs fixing:',
      many: pt ? '! {count} campos precisam de ajuste:' : '! {count} fields need fixing:',
      separator: ' · ',
    },
  };
};

const contactRecoveryFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    retained: pt ? 'Seu texto continua aqui.' : 'Your text is still here.',
    retryEmail: pt ? 'Tente de novo ou escreva para' : 'Retry, or email',
    mailtoSubject: pt ? '[ref {ref}] contato' : '[ref {ref}] contact',
    mailtoBody: pt ? 'ref: {ref}\n\n{text}' : 'ref: {ref}\n\n{text}',
    counterSeparator: '/',
    privacy: {
      text: pt
        ? 'Sua mensagem fica salva por até 90 dias (Upstash) e chega ao meu email pela Resend, onde fica sem prazo. Seu IP vira um código e não é salvo com ela. Detalhes em '
        : 'Your message is stored for up to 90 days (Upstash) and reaches my email through Resend, where it stays without a limit. Your IP becomes a code and is not saved with it. Details in ',
      linkLabel: pt ? 'Privacidade' : 'Privacy',
      href: localizedPath(locale, '/privacy'),
      end: '.',
    },
    fieldLabels: {
      name: pt ? 'nome' : 'name',
      email: 'email',
      message: pt ? 'mensagem' : 'message',
    },
  };
};

const contactErrorsFor = (locale: SiteLocale): ContactContent['errors'] => {
  const pt = locale === SITE_LOCALE.pt;
  const sendUnconfirmed = pt
    ? 'não deu para confirmar o envio da sua mensagem'
    : 'could not confirm your message was sent';
  return {
    name: {
      required: pt ? 'informe seu nome' : 'add your name',
      tooLong: pt
        ? 'use no máximo {max} caracteres, você tem {count}'
        : 'use at most {max} characters, you have {count}',
    },
    email: {
      empty: pt
        ? 'informe seu email, por exemplo {example}'
        : 'add your email, for example {example}',
      missingAt: pt ? 'falta o @, por exemplo {example}' : 'missing the @, for example {example}',
      missingDomain: pt
        ? 'falta o domínio, por exemplo {example}'
        : 'missing the domain, for example {example}',
      invalid: pt
        ? 'confira o formato, por exemplo {example}'
        : 'check the format, for example {example}',
      example: pt ? 'voce@empresa.com' : 'you@company.com',
    },
    message: {
      tooShort: pt
        ? 'escreva ao menos {min} caracteres, você tem {count}'
        : 'write at least {min} characters, you have {count}',
      tooLong: pt
        ? 'use no máximo {max} caracteres, você tem {count}'
        : 'use at most {max} characters, you have {count}',
    },
    storageUnavailable: pt
      ? 'não deu para confirmar se sua mensagem foi salva ou enviada'
      : 'could not confirm that your message was saved or sent',
    retryUnavailable: sendUnconfirmed,
    forbiddenOrigin: pt
      ? 'este formulário só funciona no próprio site'
      : 'this form only works on the site itself',
    rateLimited: pt
      ? 'muitas tentativas, tente de novo mais tarde'
      : 'too many attempts, try again later',
    requestFailed: sendUnconfirmed,
  };
};

const contactCopyFor = (locale: SiteLocale): ContactContent => {
  return {
    ...noticesFor(locale),
    ...contactSectionFor(locale),
    timezone: {
      ...timezoneOverviewFor(locale),
      ...timezoneStillFor(locale),
      ...timezonePlannerFor(locale),
      ...timezoneSummaryFor(locale),
    },
    form: {
      ...contactFieldsFor(locale),
      ...contactSubmissionFor(locale),
      ...contactRecoveryFor(locale),
    },
    errors: contactErrorsFor(locale),
  };
};

export const contactCopy: Record<SiteLocale, ContactContent> = {
  [SITE_LOCALE.en]: contactCopyFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: contactCopyFor(SITE_LOCALE.pt),
};
