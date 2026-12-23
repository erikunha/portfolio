import { z } from 'zod';

const CopySchema = z.string().min(1);

const PrivacyPartSchema = z.union([
  CopySchema,
  z.strictObject({ code: CopySchema }),
  z.strictObject({ email: z.email() }),
]);

const PrivacySectionSchema = z.strictObject({
  id: CopySchema,
  heading: CopySchema,
  body: z.array(PrivacyPartSchema).min(1),
});

export const PrivacyContentSchema = z.strictObject({
  title: CopySchema,
  description: CopySchema,
  heading: CopySchema,
  intro: CopySchema,
  sections: z.array(PrivacySectionSchema).min(1),
});

export type PrivacyPart = z.infer<typeof PrivacyPartSchema>;
export type PrivacyContent = z.infer<typeof PrivacyContentSchema>;
