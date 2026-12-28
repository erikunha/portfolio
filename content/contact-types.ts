import { z } from 'zod';

const CopySchema = z.string().min(1);
const AXIS_LABEL_COUNT = 5;

const TimezonePanelSchema = z.object({
  placeLocale: z.enum(['en', 'pt']),
  title: CopySchema,
  marker: CopySchema,
  loading: CopySchema,
  erikHours: CopySchema,
  failed: CopySchema,
  retry: CopySchema,
  stale: CopySchema,
  reload: CopySchema,
  loaded: CopySchema,
  panelLabel: CopySchema,
  status: z.object({ online: CopySchema, offHours: CopySchema }),
  clocks: z.object({ erik: CopySchema, you: CopySchema, link: CopySchema }),
  map: z.object({
    erikPlace: CopySchema,
    erikLabel: CopySchema,
    youLabel: CopySchema,
    ariaLabel: CopySchema,
  }),
  location: z.object({
    auto: CopySchema,
    picked: CopySchema,
    failed: CopySchema,
    retry: CopySchema,
    detectedAuto: CopySchema,
    detectedManual: CopySchema,
  }),
  search: z.object({
    label: CopySchema,
    placeholder: CopySchema,
    listLabel: CopySchema,
    count: CopySchema,
    countAll: CopySchema,
    loading: CopySchema,
    empty: CopySchema,
  }),
  rows: z.object({ erik: CopySchema, you: CopySchema, both: CopySchema }),
  axis: z.array(CopySchema).length(AXIS_LABEL_COUNT),
  slot: z.object({
    title: CopySchema,
    you: CopySchema,
    erik: CopySchema,
    none: CopySchema,
    separator: CopySchema,
  }),
  propose: z.object({
    label: CopySchema,
    line: CopySchema,
    sameZoneLine: CopySchema,
    added: CopySchema,
    focusLink: CopySchema,
  }),
  overlap: z.object({
    summary: CopySchema,
    range: CopySchema,
    none: CopySchema,
    separator: CopySchema,
  }),
  hours: z.object({ one: CopySchema, other: CopySchema }),
  facts: z.object({
    availabilityLabel: CopySchema,
    modeLabel: CopySchema,
    modeValue: CopySchema,
    engagementLabel: CopySchema,
    engagementValue: CopySchema,
    replyLabel: CopySchema,
    replyValue: CopySchema,
  }),
  announce: CopySchema,
});

export const ContactContentSchema = z.object({
  success: z.object({
    title: z.string().min(1),
    message: z.string().min(1),
    receipt: z.object({
      atLabel: z.string().min(1),
      dateLocale: z.string().min(1),
    }),
  }),
  queued: z.object({
    title: z.string().min(1),
    message: z.string().min(1),
    fasterLabel: z.string().min(1),
    linkLabel: z.string().min(1),
    linkGlyph: z.string().min(1),
    linkHref: z.url(),
  }),
  dismiss: z.object({
    label: z.string().min(1),
    aria: z.string().min(1),
  }),
  section: z.object({
    command: z.string().min(1),
    mobileCommand: z.string().min(1),
    email: z.email(),
    linkedinHref: z.url(),
    copyEmail: z.string().min(1),
    copyEmailCopied: z.string().min(1),
    loadingLabel: z.string().min(1),
    noscript: z.string().min(1),
  }),
  channels: z.object({
    title: z.string().min(1),
    marker: z.string().min(1),
    emailLabel: z.string().min(1),
    linkedinLabel: z.string().min(1),
    linkedinCta: z.string().min(1),
    linkedinGlyph: z.string().min(1),
    linkedinNewTabNote: z.string().min(1),
    githubLabel: z.string().min(1),
    githubAccessibleLabel: z.string().min(1),
    languagesLabel: z.string().min(1),
  }),
  timezone: TimezonePanelSchema,
  form: z.object({
    nameLabel: z.string().min(1),
    emailLabel: z.string().min(1),
    messageLabel: z.string().min(1),
    requiredNote: z.string().min(1),
    namePlaceholder: z.string().min(1),
    emailPlaceholder: z.string().min(1),
    messagePlaceholder: z.string().min(1),
    submit: z.string().min(1),
    submitting: z.string().min(1),
    sending: z.string().min(1),
    waiting: z.string().min(1),
    statusInvalid: z.string().min(1),
    statusFailed: z.string().min(1),
    errorPrefix: z.string().min(1),
    errorSummary: z.object({
      one: z.string().min(1),
      many: z.string().min(1),
      separator: z.string().min(1),
    }),
    retained: z.string().min(1),
    retryEmail: z.string().min(1),
    mailtoSubject: z.string().min(1),
    mailtoBody: z.string().min(1),
    counterSeparator: z.string().min(1),
    privacy: z.object({
      text: z.string().min(1),
      linkLabel: z.string().min(1),
      href: z.string().startsWith('/'),
      end: z.string().min(1),
    }),
    fieldLabels: z.object({
      name: z.string().min(1),
      email: z.string().min(1),
      message: z.string().min(1),
    }),
  }),
  errors: z.object({
    name: z.object({ required: z.string().min(1), tooLong: z.string().min(1) }),
    email: z.object({
      empty: z.string().min(1),
      missingAt: z.string().min(1),
      missingDomain: z.string().min(1),
      invalid: z.string().min(1),
      example: z.string().min(1),
    }),
    message: z.object({ tooShort: z.string().min(1), tooLong: z.string().min(1) }),
    storageUnavailable: z.string().min(1),
    retryUnavailable: z.string().min(1),
    rateLimited: z.string().min(1),
    forbiddenOrigin: z.string().min(1),
    requestFailed: z.string().min(1),
  }),
});

export type ContactContent = z.infer<typeof ContactContentSchema>;

export type TimezonePanelCopy = Omit<ContactContent['timezone'], 'title' | 'marker' | 'facts'>;
export type ContactFormCopy = Omit<ContactContent, 'channels' | 'section' | 'timezone'> & {
  section: Pick<ContactContent['section'], 'email'>;
};
