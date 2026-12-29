import { z } from 'zod';

const ErrorHrefSchema = z.string().regex(/^\/(?!\/)[\w/#-]*(\.pdf)?$/);
const ErrorLinkSchema = z.object({ label: z.string().min(1), href: ErrorHrefSchema });
const ErrorSentencePartSchema = ErrorLinkSchema.partial({ href: true }).extend({
  mark: z.enum([',', '.']).optional(),
  gap: z.string().min(1).optional(),
  breakAfter: z.boolean().optional(),
});
const ErrorSentenceSchema = z.array(ErrorSentencePartSchema).min(1);
export type ErrorSentencePart = z.infer<typeof ErrorSentencePartSchema>;

export const ErrorsContentSchema = z.object({
  notFound: z.object({
    metaTitle: z.string().min(1),
    code: z.literal('404'),
    codeLabel: z.string().min(1),
    title: z.string().min(1),
    sentence: ErrorSentenceSchema,
    askedLabel: z.string().min(1),
    askedFallback: z.string().min(1),
    pathFallback: z.string().min(1),
  }),
  serverError: z.object({
    code: z.literal('500'),
    codeLabel: z.string().min(1),
    metaTitle: z.string().min(1),
    title: z.string().min(1),
    sentence: ErrorSentenceSchema,
    warning: z.string().min(1),
    mailLabel: z.string().min(1),
    refLabel: z.string().min(1),
    copyLabel: z.string().min(1),
    copiedAnnouncement: z.string().min(1),
  }),
  noscript: z.object({ text: z.string().min(1), contact: ErrorLinkSchema }),
  componentUnavailable: z.string().min(1),
  componentExplanation: z.string().min(1),
  reloadLabel: z.string().min(1),
});
export type ErrorsContent = z.infer<typeof ErrorsContentSchema>;
export const ErrorsClientContentSchema = ErrorsContentSchema.pick({
  componentUnavailable: true,
  componentExplanation: true,
  reloadLabel: true,
}).extend({
  retryLabel: z.string().min(1),
  readyAnnouncement: z.string().min(1),
  waitingForNetwork: z.string().min(1),
  stillLoading: z.object({ terminal: z.string().min(1), form: z.string().min(1) }),
  typedKept: z.string().min(1),
  notLoaded: z.object({ terminal: z.string().min(1), form: z.string().min(1) }),
});
export type ErrorsClientContent = z.infer<typeof ErrorsClientContentSchema>;
