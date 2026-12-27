import { z } from 'zod';

const CITY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COUNTRY_CODE = /^[A-Z]{2}$/;

const LocalizedNameSchema = z.object({ en: z.string().min(1), pt: z.string().min(1) });

export const CitiesSchema = z
  .array(
    LocalizedNameSchema.extend({
      id: z.string().regex(CITY_ID),
      country: z.string().regex(COUNTRY_CODE),
      zone: z.string().min(1),
      region: LocalizedNameSchema.optional(),
    }),
  )
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, {
    message: 'every city id must be unique',
  });
export type City = z.infer<typeof CitiesSchema>[number];
