import { z } from 'zod';

const LATITUDE_LIMIT = 90;
const LONGITUDE_LIMIT = 180;
const SMALLEST_SIZE = 4;
const CITY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const COUNTRY_CODE = /^[A-Z]{2}$/;

const LocalizedNameSchema = z.object({ en: z.string().min(1), pt: z.string().min(1) });

export const CitiesSchema = z
  .array(
    LocalizedNameSchema.extend({
      id: z.string().regex(CITY_ID),
      country: z.string().regex(COUNTRY_CODE),
      zone: z.string().min(1),
      lat: z.number().min(-LATITUDE_LIMIT).max(LATITUDE_LIMIT),
      lon: z.number().min(-LONGITUDE_LIMIT).max(LONGITUDE_LIMIT),
      region: z.union([z.string().min(1), LocalizedNameSchema]).optional(),
      size: z.number().int().min(1).max(SMALLEST_SIZE),
      also: z.array(z.string().min(1)).optional(),
      zoneDefault: z.literal(true).optional(),
      aloneFor: z.array(z.string().min(1)).min(1).optional(),
    }),
  )
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, {
    message: 'every city id must be unique',
  });
export type City = z.infer<typeof CitiesSchema>[number];
